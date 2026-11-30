const express = require('express');
const { HttpError } = require('./sessionService');

function createApp({ sessionService }) {
  const app = express();
  app.use(express.json());

  app.get('/health', (req, res) => res.status(200).send('OK'));

  app.post('/sessions', async (req, res) => {
    try {
      const { studentId, toolId } = req.body || {};
      const result = await sessionService.requestSession({ studentId, toolId });
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
      console.error(err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  return app;
}

module.exports = { createApp };
