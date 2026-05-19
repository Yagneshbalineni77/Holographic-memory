import twilio from 'twilio';

// Initialize the Twilio client
const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;

// We'll instantiate this when needed, or keep it lazy
let client: twilio.Twilio | null = null;

export const getTwilioClient = () => {
  if (!client) {
    if (!accountSid || !authToken) {
      console.warn("TWILIO_ACCOUNT_SID or TWILIO_AUTH_TOKEN is not set.");
      return null;
    }
    client = twilio(accountSid, authToken);
  }
  return client;
};

export const sendWhatsAppMessage = async (to: string, body: string) => {
  const twilioClient = getTwilioClient();
  const fromNumber = process.env.TWILIO_WHATSAPP_NUMBER;

  if (!twilioClient || !fromNumber) {
    console.warn("Twilio client or TWILIO_WHATSAPP_NUMBER not configured. Message not sent:", body);
    return;
  }

  try {
    const message = await twilioClient.messages.create({
      body: body,
      from: fromNumber,
      to: to
    });
    console.log(`[Twilio] Sent message to ${to}. SID: ${message.sid}`);
    return message;
  } catch (error) {
    console.error(`[Twilio] Error sending message to ${to}:`, error);
    throw error;
  }
};
