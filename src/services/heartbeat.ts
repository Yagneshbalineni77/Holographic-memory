import cron from 'node-cron';
import { prisma } from '../db.js';
import { processMessage } from './gemini.js';

export function startHeartbeat() {
  // Run every 30 minutes
  cron.schedule('*/30 * * * *', async () => {
    console.log('[Heartbeat] Running proactive check...');
    try {
      const activeUsers = await prisma.user.findMany({
        where: { isActive: true }
      });

      const now = new Date();
      // Extremely simplified timezone handling for prototyping:
      // Assumes the server is roughly aligned with the user, or simple math.
      // In production, we'd accurately map `now` to the user's `timezone` string.
      const currentHour = now.getHours();

      for (const user of activeUsers) {
        // Quiet hours check
        const { quietHoursStart, quietHoursEnd } = user;
        let isQuietHours = false;
        
        if (quietHoursStart > quietHoursEnd) {
           // e.g. 22 to 8
           if (currentHour >= quietHoursStart || currentHour < quietHoursEnd) isQuietHours = true;
        } else {
           // e.g. 1 to 5
           if (currentHour >= quietHoursStart && currentHour < quietHoursEnd) isQuietHours = true;
        }

        if (isQuietHours) {
          console.log(`[Heartbeat] User ${user.phoneNumber} is in quiet hours. Skipping.`);
          continue;
        }

        // Trigger a silent gemini prompt
        const prompt = `[SYSTEM HEARTBEAT TICK] 
It is currently ${now.toISOString()}. 
Review your memory and any reminders for me. 
Is there anything you need to proactively tell me right now? 
If NO, output strictly the word "NULL". 
If YES, output the message you want to send me.`;

        // We use processMessage exactly as if the user sent this system prompt.
        // The Gemini logic will need to handle the "NULL" case by not sending a Twilio message.
        // Wait, processMessage sends whatever Gemini outputs. We need a small variant or just let Gemini send it.
        // Let's create a specialized call for the heartbeat if we want to intercept NULL.
        
        // Actually, for simplicity in Phase 4, we will let Gemini output "NULL" and we just intercept it inside processMessage.
        // Or better yet, we can do the interception right here if we decoupled `chat.sendMessage` from `sendWhatsAppMessage`.
        // Since we tied them together in `gemini.ts` for Phase 3, we'll send a special system prefix.
        
        await processMessage(user.id, user.phoneNumber, prompt, true);
      }

    } catch (error) {
      console.error('[Heartbeat] Error during execution:', error);
    }
  });
}
