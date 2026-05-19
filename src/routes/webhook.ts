import { Router, Request, Response } from 'express';
import { sendWhatsAppMessage } from '../services/twilio.js';
import { prisma } from '../db.js';
import { processMessage } from '../services/gemini.js';

const router: Router = Router();

router.post('/whatsapp', async (req: Request, res: Response) => {
  const { Body, From, ProfileName } = req.body;
  
  console.log(`[Webhook] Received message from ${From} (${ProfileName || 'Unknown'}): ${Body}`);

  // Twilio expects a 200 OK fast. We send it immediately.
  res.status(200).send('<Response></Response>');

  try {
    // 1. Find or create the User
    let user = await prisma.user.findUnique({
      where: { phoneNumber: From }
    });

    if (!user) {
      console.log(`[Webhook] Creating new user for ${From}`);
      user = await prisma.user.create({
        data: {
          phoneNumber: From,
          displayName: ProfileName,
        }
      });
      // Optionally reply with a welcome message on first contact
      await sendWhatsAppMessage(From, `Welcome to the AI Assistant!`);
    }

    // Call the Gemini processing loop
    // Notice we do NOT await here if we want to release the webhook quickly.
    // However, to capture errors sequentially during testing we await it.
    await processMessage(user.id, From, Body);

  } catch (error) {
    console.error('[Webhook] Error processing message:', error);
  }
});

export default router;
