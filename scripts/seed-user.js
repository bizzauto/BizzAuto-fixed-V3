// Seed script - creates a demo user & business
// Run: SEED_ADMIN_PASSWORD="<strong-password>" node scripts/seed-user.js

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const email = process.env.SEED_ADMIN_EMAIL || 'bizzautoai.solution@gmail.com';
  const password = process.env.SEED_ADMIN_PASSWORD;
  const name = process.env.SEED_ADMIN_NAME || 'Demo User';

  if (!password || password.length < 12) {
    console.error('SEED_ADMIN_PASSWORD is required and must be at least 12 characters long.');
    console.error('Use a strong unique password; never commit it to the repository.');
    process.exit(1);
  }

  // Check if user exists
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log('User already exists:', existing.email);
    await prisma.$disconnect();
    return;
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  // Create business
  const business = await prisma.business.create({
    data: {
      name: 'BizzAuto Solutions',
      type: 'general',
      plan: 'PROFESSIONAL',
      email,
      phone: '+91 8983027975',
    },
  });

  // Create user
  const user = await prisma.user.create({
    data: {
      email,
      password: hashedPassword,
      name,
      role: 'OWNER',
      businessId: business.id,
      isActive: true,
      emailVerified: new Date(),
    },
  });

  console.log('User created:', user.email);
  console.log('Business created:', business.name);

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error('Seed failed:', e.message || e);
  prisma.$disconnect();
  process.exit(1);
});
