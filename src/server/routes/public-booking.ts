import { Router, Response } from 'express';
import type { TypedRequest } from '../middleware/auth.js';
import { prisma } from '../db.js';

const router = Router();

router.get('/:businessId', async (req: TypedRequest, res: Response) => {
  try {
    const business = await prisma.business.findUnique({
      where: { id: req.params.businessId },
      select: { name: true, phone: true, email: true, city: true, timezone: true },
    });

    if (!business) {
      return res.status(404).json({ success: false, error: 'Business not found' });
    }

    res.json({ success: true, data: business });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message || 'Failed to load booking details' });
  }
});

router.post('/:businessId', async (req: TypedRequest, res: Response) => {
  try {
    const { name, phone, email, service, startTime, endTime } = req.body;
    const businessId = req.params.businessId;

    if (!name || !phone || !startTime || !endTime) {
      return res.status(400).json({ success: false, error: 'Name, phone, start time, and end time are required' });
    }

    const start = new Date(startTime);
    const end = new Date(endTime);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end) {
      return res.status(400).json({ success: false, error: 'Invalid appointment time' });
    }
    if (start <= new Date()) {
      return res.status(400).json({ success: false, error: 'Appointment must be in the future' });
    }

    const business = await prisma.business.findUnique({ where: { id: businessId }, select: { id: true } });
    if (!business) {
      return res.status(404).json({ success: false, error: 'Business not found' });
    }

    let contact = await prisma.contact.findFirst({ where: { businessId, phone } });
    if (!contact) {
      contact = await prisma.contact.create({
        data: {
          businessId,
          name: String(name).trim(),
          phone: String(phone).trim(),
          email: email ? String(email).trim() : null,
          source: 'booking-widget',
        },
      });
    }

    const appointment = await prisma.appointment.create({
      data: {
        businessId,
        contactId: contact.id,
        title: service || 'Appointment request',
        service: service || null,
        startTime: start,
        endTime: end,
        status: 'pending',
        createdBy: 'public-booking-widget',
      },
      select: { id: true, title: true, startTime: true, endTime: true, status: true },
    });

    res.status(201).json({ success: true, data: appointment });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message || 'Failed to create appointment request' });
  }
});

export default router;
