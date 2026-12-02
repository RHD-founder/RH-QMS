import "dotenv/config";
import { randomBytes } from "node:crypto";
import { prisma } from "../src/lib/db/prisma";
import { hashPassword } from "../src/lib/security/password";
import type { ClinicStatus } from "../src/generated/prisma/client";

function parseArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        args[key] = next;
        i += 1;
      } else {
        args[key] = "true";
      }
    }
  }
  return args;
}

function randomKey(prefix: string): string {
  return `${prefix}-${randomBytes(6).toString("hex")}`;
}

async function main() {
  const [, , command, ...rest] = process.argv;
  const args = parseArgs(rest);

  if (!command || command === "help") {
    console.log(`
OPD QMS RH — Direct Operator CLI (No Super Admin UI)

Commands:
  list
  create       --slug <slug> --name <clinicName> --admin-user <username> --admin-pass <password> [--admin-name <name>] [--max-doctors 5] [--max-displays 2]
  set-status   --slug <slug> --status <ACTIVE|TRIAL|SUSPENDED>
  set-quotas   --slug <slug> [--max-doctors <n>] [--max-displays <n>]
  reset-admin  --slug <slug> --user <username> --pass <newPassword>
`);
    return;
  }

  if (command === "list") {
    const clinics = await prisma.clinic.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        _count: {
          select: { doctors: true, displayScreens: true, users: true, tokens: true },
        },
      },
    });
    console.table(
      clinics.map((c) => ({
        slug: c.slug,
        name: c.name,
        status: c.status,
        doctors: `${c._count.doctors}/${c.maxDoctors}`,
        displays: `${c._count.displayScreens}/${c.maxDisplays}`,
        tokens: c._count.tokens,
        queueOpen: c.isQueueOpen,
      })),
    );
    return;
  }

  if (command === "create") {
    const slug = (args.slug || "").trim().toLowerCase();
    const name = (args.name || "").trim();
    const adminUser = (args["admin-user"] || "admin").trim().toLowerCase();
    const adminPass = args["admin-pass"];
    const adminName = (args["admin-name"] || "Clinic Admin").trim();
    const maxDoctors = Number(args["max-doctors"] || 5);
    const maxDisplays = Number(args["max-displays"] || 2);

    if (!slug || !name || !adminPass) {
      throw new Error(
        "Required: --slug <slug> --name <clinicName> --admin-pass <password>",
      );
    }

    const passwordHash = await hashPassword(adminPass);
    const qrCheckInKey = randomKey(slug);
    const displayKey = randomKey(`${slug}-tv`);

    const clinic = await prisma.$transaction(async (tx) => {
      const created = await tx.clinic.create({
        data: {
          slug,
          name,
          status: "ACTIVE",
          qrCheckInKey,
          maxDoctors,
          maxDisplays,
          users: {
            create: {
              name: adminName,
              username: adminUser,
              passwordHash,
              role: "CLINIC_ADMIN",
            },
          },
          displayScreens: {
            create: {
              name: "Main Waiting Room TV",
              displayKey,
            },
          },
        },
      });
      return created;
    });

    console.log("Clinic provisioned successfully:");
    console.log({
      slug: clinic.slug,
      loginUrl: `/c/${clinic.slug}/login`,
      adminUser,
      qrCheckInUrl: `/checkin/${clinic.qrCheckInKey}`,
      tvDisplayUrl: `/display/${displayKey}`,
    });
    return;
  }

  if (command === "set-status") {
    const slug = (args.slug || "").trim().toLowerCase();
    const status = (args.status || "").toUpperCase() as ClinicStatus;
    if (!slug || !["ACTIVE", "TRIAL", "SUSPENDED"].includes(status)) {
      throw new Error("Required: --slug <slug> --status <ACTIVE|TRIAL|SUSPENDED>");
    }
    const updated = await prisma.clinic.update({
      where: { slug },
      data: { status },
    });
    console.log(`Updated ${updated.slug} status -> ${updated.status}`);
    return;
  }

  if (command === "set-quotas") {
    const slug = (args.slug || "").trim().toLowerCase();
    if (!slug) throw new Error("Required: --slug <slug>");
    const data: { maxDoctors?: number; maxDisplays?: number } = {};
    if (args["max-doctors"]) data.maxDoctors = Number(args["max-doctors"]);
    if (args["max-displays"]) data.maxDisplays = Number(args["max-displays"]);
    const updated = await prisma.clinic.update({
      where: { slug },
      data,
    });
    console.log(
      `Updated ${updated.slug} quotas: maxDoctors=${updated.maxDoctors}, maxDisplays=${updated.maxDisplays}`,
    );
    return;
  }

  if (command === "reset-admin") {
    const slug = (args.slug || "").trim().toLowerCase();
    const username = (args.user || "admin").trim().toLowerCase();
    const pass = args.pass;
    if (!slug || !pass) {
      throw new Error("Required: --slug <slug> --pass <newPassword>");
    }
    const clinic = await prisma.clinic.findUnique({ where: { slug } });
    if (!clinic) throw new Error(`Clinic '${slug}' not found`);
    const passwordHash = await hashPassword(pass);
    await prisma.user.update({
      where: { clinicId_username: { clinicId: clinic.id, username } },
      data: { passwordHash, isActive: true, sessionVersion: { increment: 1 } },
    });
    console.log(`Password reset for ${username}@${slug}`);
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

main()
  .catch((err) => {
    console.error("CLI Error:", err.message || err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
