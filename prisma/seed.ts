import "dotenv/config";
import { prisma } from "../src/lib/db/prisma";
import { hashPassword } from "../src/lib/security/password";
import { getClinicQueueDate, normalizePatientName } from "../src/lib/db/date";

async function main() {
  const existing = await prisma.clinic.findUnique({
    where: { slug: "citycare" },
  });
  if (existing) {
    console.log("Demo clinic 'citycare' already seeded.");
    return;
  }

  const adminHash = await hashPassword("Admin@123");
  const deskHash = await hashPassword("Desk@123");
  const docHash = await hashPassword("Doctor@123");

  const clinic = await prisma.clinic.create({
    data: {
      slug: "citycare",
      name: "City Care Polyclinic",
      phone: "+91 98765 43210",
      address: "GS Road, Guwahati",
      timezone: "Asia/Kolkata",
      status: "ACTIVE",
      isQueueOpen: true,
      qrCheckInKey: "citycare-qr-main",
      qrEnabled: true,
      qrAutoIssueToken: true,
      maxDoctors: 5,
      maxDisplays: 2,
      maskPatientName: true,
      voiceAnnounce: true,
      tickerMessage:
        "Welcome to City Care Polyclinic — Please watch the TV screen for your token number and room.",
    },
  });

  await prisma.user.createMany({
    data: [
      {
        clinicId: clinic.id,
        name: "Clinic Manager",
        username: "admin",
        passwordHash: adminHash,
        role: "CLINIC_ADMIN",
      },
      {
        clinicId: clinic.id,
        name: "Front Desk 1",
        username: "desk1",
        passwordHash: deskHash,
        role: "RECEPTION",
      },
    ],
  });

  const doc1User = await prisma.user.create({
    data: {
      clinicId: clinic.id,
      name: "Dr. Anirban Sharma",
      username: "dr.sharma",
      passwordHash: docHash,
      role: "DOCTOR",
      doctorProfile: {
        create: {
          clinicId: clinic.id,
          displayName: "Dr. Anirban Sharma",
          specialty: "General Medicine",
          roomNumber: "Room 1",
          tokenPrefix: "A",
          availability: "AVAILABLE",
          avgConsultMins: 8,
        },
      },
    },
    include: { doctorProfile: true },
  });

  const doc2User = await prisma.user.create({
    data: {
      clinicId: clinic.id,
      name: "Dr. Priya Nair",
      username: "dr.nair",
      passwordHash: docHash,
      role: "DOCTOR",
      doctorProfile: {
        create: {
          clinicId: clinic.id,
          displayName: "Dr. Priya Nair",
          specialty: "Pediatrics",
          roomNumber: "Room 2",
          tokenPrefix: "B",
          availability: "AVAILABLE",
          avgConsultMins: 10,
        },
      },
    },
    include: { doctorProfile: true },
  });

  await prisma.displayScreen.create({
    data: {
      clinicId: clinic.id,
      name: "Main Lobby Waiting TV",
      displayKey: "citycare-lobby-tv",
      doctorFilterIds: [],
      isActive: true,
    },
  });

  const p1 = await prisma.patient.create({
    data: {
      clinicId: clinic.id,
      uhid: "CC-0001",
      fullName: "Rahul Verma",
      normalizedName: normalizePatientName("Rahul Verma"),
      phone: "9876500001",
      age: 34,
      gender: "Male",
    },
  });

  const p2 = await prisma.patient.create({
    data: {
      clinicId: clinic.id,
      uhid: "CC-0002",
      fullName: "Ananya Das",
      normalizedName: normalizePatientName("Ananya Das"),
      phone: "9876500002",
      age: 28,
      gender: "Female",
    },
  });

  const p3 = await prisma.patient.create({
    data: {
      clinicId: clinic.id,
      uhid: "CC-0003",
      fullName: "Aarav Das",
      normalizedName: normalizePatientName("Aarav Das"),
      phone: "9876500002",
      age: 6,
      gender: "Male",
    },
  });

  const queueDate = getClinicQueueDate(clinic.timezone);

  if (doc1User.doctorProfile && doc2User.doctorProfile) {
    await prisma.queueToken.create({
      data: {
        clinicId: clinic.id,
        doctorId: doc1User.doctorProfile.id,
        patientId: p1.id,
        queueDate,
        tokenNumber: 1,
        tokenCode: "A-01",
        queueOrder: BigInt(1000),
        source: "RECEPTION",
        visitType: "WALK_IN",
        trackSecret: "demo-track-a01",
        priority: "NORMAL",
        status: "IN_CONSULTATION",
        calledAt: new Date(),
      },
    });

    await prisma.queueToken.create({
      data: {
        clinicId: clinic.id,
        doctorId: doc1User.doctorProfile.id,
        patientId: p2.id,
        queueDate,
        tokenNumber: 2,
        tokenCode: "A-02",
        queueOrder: BigInt(2000),
        source: "QR_SELF",
        visitType: "WALK_IN",
        trackSecret: "demo-track-a02",
        priority: "NORMAL",
        status: "WAITING",
      },
    });

    await prisma.queueToken.create({
      data: {
        clinicId: clinic.id,
        doctorId: doc2User.doctorProfile.id,
        patientId: p3.id,
        queueDate,
        tokenNumber: 1,
        tokenCode: "B-01",
        queueOrder: BigInt(1000),
        source: "RECEPTION",
        visitType: "WALK_IN",
        trackSecret: "demo-track-b01",
        priority: "URGENT",
        status: "WAITING",
      },
    });
  }

  console.log("Seeded demo clinic 'citycare' with Admin, Reception, 2 Doctors, TV Display & sample tokens.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
