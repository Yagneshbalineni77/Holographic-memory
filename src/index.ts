import express, { Request, Response } from 'express';
import dotenv from 'dotenv';
import webhookRoutes from './routes/webhook.js';

dotenv.config();

const app = express();
const port = process.env.PORT || 3000;

// Middleware to parse URL-encoded bodies (Twilio sends application/x-www-form-urlencoded)
app.use(express.urlencoded({ extended: true }));
// Middleware to parse JSON bodies
app.use(express.json());

import { startHeartbeat } from './services/heartbeat.js';

// Routes
app.use('/webhook', webhookRoutes);

// Health check endpoint
app.get('/', (req: Request, res: Response) => {
  res.send('WhatsApp AI Assistant Backend is running');
});

// Start scheduler
startHeartbeat();

app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
});
