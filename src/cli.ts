import readline from 'readline';
import { prisma } from './db.js';
import { processMessage } from './services/gemini.js';

// We want to hijack the `sendWhatsAppMessage` inside gemini.ts for CLI testing.
// However, since `processMessage` imports `sendWhatsAppMessage` directly, we can't easily mock it without Jest.
// Let's just create a test number. In Twilio, sending to an invalid number errors out, but we can catch it.

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const CLI_PHONE = 'whatsapp:+19990000000'; // Fake number

async function startCli() {
  console.log("==========================================================");
  console.log("🤖 WhatsApp AI Assistant - LOCAL TERMINAL TESTING MODE 🤖");
  console.log("==========================================================");
  
  // Create or find dummy CLI user
  let user = await prisma.user.findUnique({ where: { phoneNumber: CLI_PHONE } });
  if (!user) {
    user = await prisma.user.create({
      data: {
        phoneNumber: CLI_PHONE,
        displayName: "CLI Tester"
      }
    });
  }

  // Hook into console.log to show when Gemini sends a message, since sendWhatsAppMessage will fail
  const originalLog = console.log;
  console.log = (...args) => {
    if (typeof args[0] === 'string' && args[0].startsWith('[Gemini] Final Reply:')) {
      originalLog('\n\x1b[32m🤖 BOT:\x1b[0m', args[0].replace('[Gemini] Final Reply: ', ''));
    } else {
      originalLog(...args);
    }
  };

  const ask = () => {
    rl.question('\n\x1b[36m👤 YOU:\x1b[0m ', async (msg) => {
      if (msg.toLowerCase() === 'exit') {
        console.log("Goodbye!");
        process.exit(0);
      }
      
      try {
        await processMessage(user!.id, CLI_PHONE, msg);
      } catch (err) {
        console.error("Error processing message locally:", err);
      }
      
      ask(); // Loop back
    });
  };

  ask();
}

startCli().catch(console.error);
