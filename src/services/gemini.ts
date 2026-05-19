import { GoogleGenAI, Type, Schema } from '@google/genai';
import { MemoryManager } from '../memory/manager.js';
import { prisma } from '../db.js';
import { sendWhatsAppMessage } from './twilio.js';

// Initialize the Gemini client
// Note: @google/genai uses process.env.GEMINI_API_KEY automatically if present
const ai = new GoogleGenAI({});

const SYSTEM_PROMPT_TEMPLATE = `You are a helpful, proactive AI assistant communicating with a user over WhatsApp.
You have access to a long-term associative memory system (HRR) and can set reminders.

CRITICAL RULES:
1. Be concise. WhatsApp messages should be short and punchy. No essays.
2. Use tools to check memory before answering personal questions.
3. If the user tells you a fact, SAVE IT using the save_memory tool.
4. If the user asks you to remind them of something, use the set_reminder tool.

USER PERMANENT CONTEXT:
{CONTEXT}
`;

const tools = [
  {
    name: 'search_memory',
    description: 'Searches the user\'s long-term holographic memory for facts about a specific topic.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'The topic or question to search memory for (e.g. "dog name", "favorite food").'
        }
      },
      required: ['query']
    }
  },
  {
    name: 'save_memory',
    description: 'Saves a new fact to the user\'s long-term memory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        key: {
          type: Type.STRING,
          description: 'A short, semantic category or subject (e.g. "Dog name", "Wife\'s birthday").'
        },
        value: {
          type: Type.STRING,
          description: 'The actual fact to remember (e.g. "Rex", "October 12th").'
        }
      },
      required: ['key', 'value']
    }
  },
  {
    name: 'set_reminder',
    description: 'Sets a proactive reminder for the user at a specific future time.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        message: {
          type: Type.STRING,
          description: 'The message to send the user when the reminder triggers.'
        },
        minutesFromNow: {
          type: Type.INTEGER,
          description: 'How many minutes from now to trigger the reminder.'
        }
      },
      required: ['message', 'minutesFromNow']
    }
  }
];

export async function processMessage(userId: string, phoneNumber: string, userMessage: string, isSilent: boolean = false): Promise<void> {
  // 1. Fetch user's permanent context to build the system prompt
  const permanentContextRows = await prisma.permanentContext.findMany({
    where: { userId }
  });
  
  const contextString = permanentContextRows.length > 0
    ? permanentContextRows.map((row: any) => `- ${row.key}: ${row.value}`).join('\n')
    : 'No permanent context yet.';

  const systemInstruction = SYSTEM_PROMPT_TEMPLATE.replace('{CONTEXT}', contextString);

  const memoryManager = new MemoryManager(userId);

  // 2. Start Gemini session with tools
  // Note: Using genai SDK directly
  const chat = ai.chats.create({
    model: 'gemini-2.5-flash',
    config: {
      systemInstruction: systemInstruction,
      tools: [{ functionDeclarations: tools as any }],
      temperature: 0.7,
    }
  });

  try {
    console.log(`[Gemini] Sending message for user ${phoneNumber}: "${userMessage}"`);
    let response = await chat.sendMessage({ message: userMessage });

    // 3. Handle Tool Calls Loop
    // We process tool calls until Gemini gives us a final text response.
    let maxLoops = 5;
    while (response.functionCalls && response.functionCalls.length > 0 && maxLoops > 0) {
      maxLoops--;
      const call = response.functionCalls[0]; // Process one tool at a time for simplicity
      console.log(`[Gemini] Tool Call: ${call.name}`, call.args);

      let toolResult: any = { status: 'success' };

      try {
        if (call.name === 'search_memory') {
          const query = call.args?.['query'] as string;
          const memory = await memoryManager.recall(query);
          toolResult.found = memory ? true : false;
          toolResult.memory = memory || 'Memory not found.';
          
        } else if (call.name === 'save_memory') {
          const key = call.args?.['key'] as string;
          const value = call.args?.['value'] as string;
          await memoryManager.remember(key, value);
          toolResult.message = `Saved to memory successfully: ${key} = ${value}`;
          
        } else if (call.name === 'set_reminder') {
          const minutes = call.args?.['minutesFromNow'] as number;
          const message = call.args?.['message'] as string;
          
          const triggerAt = new Date(Date.now() + minutes * 60000);
          await prisma.reminder.create({
            data: {
              userId,
              message,
              triggerAt
            }
          });
          toolResult.message = `Reminder set for ${triggerAt.toISOString()}`;
        }
      } catch (error: any) {
        console.error(`[Gemini] Error executing tool ${call.name}:`, error);
        toolResult = { status: 'error', error: error.message };
      }

      // Send the tool result back to Gemini
      console.log(`[Gemini] Returning tool result to model`);
      response = await chat.sendMessage({
        message: [
          {
            functionResponse: {
              name: call.name,
              response: toolResult,
            }
          }
        ]
      });
    }

    // 4. Send final text back via Twilio
    const finalReply = response.text || "";
    console.log(`[Gemini] Final Reply: ${finalReply}`);
    
    if (isSilent && (finalReply.trim() === 'NULL' || finalReply.trim() === '')) {
      console.log(`[Gemini] Heartbeat silent completion.`);
      return;
    }
    
    await sendWhatsAppMessage(phoneNumber, finalReply || "I processed that, but have nothing else to say.");

  } catch (err) {
    console.error('[Gemini] Chat exception:', err);
    await sendWhatsAppMessage(phoneNumber, 'Sorry, I encountered an error processing your request.');
  }
}
