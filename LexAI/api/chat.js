module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { messages, system } = req.body;

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'No messages provided.' });
    }

    const groqKey = process.env.GROQ_API_KEY;
    const geminiKey = process.env.GEMINI_API_KEY;

    // ── GROQ (primary — 14,400 free requests/day) ──
    if (groqKey) {
      const groqModels = [
        'llama-3.3-70b-versatile',
        'llama3-8b-8192',
        'mixtral-8x7b-32768',
        'gemma2-9b-it'
      ];

      const groqMessages = [
        { role: 'system', content: system },
        ...messages.map(m => ({ role: m.role, content: String(m.content) }))
      ];

      for (const model of groqModels) {
        try {
          const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${groqKey}`
            },
            body: JSON.stringify({
              model,
              messages: groqMessages,
              max_tokens: 2048,
              temperature: 0.7
            })
          });

          const data = await response.json();

          if (!response.ok) {
            console.log(`[LexAI] Groq ${model} failed (${response.status}) — trying next...`);
            continue;
          }

          const reply = data?.choices?.[0]?.message?.content;
          if (reply) {
            console.log(`[LexAI] ✓ Answered by Groq: ${model}`);
            return res.status(200).json({ reply });
          }
        } catch (e) {
          console.log(`[LexAI] Groq ${model} error: ${e.message}`);
          continue;
        }
      }
    }

    // ── GEMINI (fallback) ──
    if (geminiKey) {
      const contents = [
        { role: 'user', parts: [{ text: system }] },
        { role: 'model', parts: [{ text: 'Understood. I am LexAI, ready to help with all legal and business matters.' }] }
      ];
      for (const m of messages) {
        contents.push({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: String(m.content) }]
        });
      }

      const geminiModels = ['gemini-1.5-flash', 'gemini-1.5-flash-8b', 'gemini-1.5-pro'];
      const geminiBody = JSON.stringify({
        contents,
        generationConfig: { temperature: 0.7, maxOutputTokens: 2048, topP: 0.9 },
        safetySettings: [
          { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_ONLY_HIGH' },
          { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_ONLY_HIGH' },
          { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_ONLY_HIGH' },
          { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_ONLY_HIGH' }
        ]
      });

      for (const model of geminiModels) {
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`;
          const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: geminiBody
          });
          const data = await response.json();

          if (!response.ok) {
            console.log(`[LexAI] Gemini ${model} failed: ${data?.error?.message}`);
            continue;
          }

          const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (reply) {
            console.log(`[LexAI] ✓ Answered by Gemini: ${model}`);
            return res.status(200).json({ reply });
          }
        } catch (e) {
          console.log(`[LexAI] Gemini ${model} error: ${e.message}`);
          continue;
        }
      }
    }

    return res.status(503).json({
      error: 'AI is experiencing high demand. Please wait 30 seconds and try again!'
    });

  } catch (err) {
    console.error('[LexAI] Fatal error:', err.message);
    return res.status(500).json({ error: 'Server error: ' + err.message });
  }
};
