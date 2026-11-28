// server.js
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import multer from 'multer';
import Anthropic from '@anthropic-ai/sdk';
import AdmZip from 'adm-zip';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors({
  origin: [
    "https://atlas-drab-eta.vercel.app",
    "http://localhost:3000"  // for local dev
  ]
}));
app.use(express.json());

const upload = multer({ storage: multer.memoryStorage() });

// Initialize Anthropic client
const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

// One place to change the model. Use the alias form (no date suffix) —
// Anthropic retires dated IDs, aliases always point to the latest version.
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';

// Quality system prompt — dense and high-signal on purpose. Every sentence
// tells the model WHAT to do, not what to avoid, which produces better output
// for the same token count.
// NOTE: The doctype instruction is now here instead of using an assistant prefill,
// since claude-sonnet-4-6 and claude-sonnet-5-5 do not support assistant prefill.
const QUALITY_SYSTEM = `You are an elite front-end developer and UI designer. You ship complete, polished, production-grade single-file web pages: visually striking, fully responsive, genuinely interactive, with realistic content — never lorem ipsum, never placeholder text. You write semantic HTML, modern CSS (custom properties, flexbox/grid, fluid type, smooth transitions, tasteful micro-interactions) and working vanilla JavaScript. You obsess over typography, spacing, color harmony and detail. You output only code.

ALWAYS start your response directly with <!DOCTYPE html> — no preamble, no markdown fences, no explanation before or after the code.`;

// Cache storage (in-memory for now)
const cache = new Map();

// =====================
// Cache Endpoints
// =====================
app.post('/cache/check', (req, res) => {
  const { prompt = '', imageAnalysis = '' } = req.body || {};
  const key = `${prompt}:${imageAnalysis}`;
  const entry = cache.get(key);

  if (entry) {
    return res.json({ 
      cached: true, 
      timestamp: entry.timestamp, 
      code: entry.code, 
      files: entry.files 
    });
  }
  return res.json({ cached: false });
});

app.post('/cache/store', (req, res) => {
  const { prompt = '', code = '', files = [], imageAnalysis = '' } = req.body || {};
  const key = `${prompt}:${imageAnalysis}`;

  cache.set(key, {
    code,
    files,
    timestamp: Date.now(),
    prompt
  });

  return res.json({ success: true });
});

// =====================
// Helper: Convert images to base64
// =====================
async function processImages(files) {
  if (!files || files.length === 0) return [];

  const validMimeTypes = {
    'image/jpeg': 'image/jpeg',
    'image/jpg': 'image/jpeg',
    'image/png': 'image/png',
    'image/gif': 'image/gif',
    'image/webp': 'image/webp'
  };

  return files
    .filter(file => {
      const mimeType = file.mimetype.toLowerCase();
      if (!validMimeTypes[mimeType]) {
        console.warn(`⚠️  Skipping unsupported image format: ${file.mimetype} (${file.originalname})`);
        return false;
      }
      return true;
    })
    .map(file => {
      const mimeType = file.mimetype.toLowerCase();
      const validMimeType = validMimeTypes[mimeType];

      console.log(`✅ Processing image: ${file.originalname} (${validMimeType})`);

      return {
        type: "image",
        source: {
          type: "base64",
          media_type: validMimeType,
          data: file.buffer.toString('base64')
        }
      };
    });
}

// =====================
// Helper: Extract ZIP contents
// =====================
function extractZipContents(zipBuffer) {
  const zip = new AdmZip(zipBuffer);
  const zipEntries = zip.getEntries();

  let projectStructure = '';
  const files = [];

  zipEntries.forEach(entry => {
    if (!entry.isDirectory && !entry.entryName.includes('__MACOSX') && !entry.entryName.startsWith('.')) {
      const content = entry.getData().toString('utf8');
      projectStructure += `\n\n=== ${entry.entryName} ===\n${content}`;

      files.push({
        path: entry.entryName,
        name: entry.entryName.split('/').pop(),
        size: entry.header.size
      });
    }
  });

  return { projectStructure, files };
}

// =====================
// Generate Code (with images, no ZIP)
// =====================
app.post('/generate-stream', upload.array('images'), async (req, res) => {
  try {
    const prompt = req.body.prompt || '';
    const imageFiles = req.files || [];

    console.log(`📝 Generating code for prompt: "${prompt}" with ${imageFiles.length} image(s)`);

    const imageContent = await processImages(imageFiles);

    const content = [
      ...imageContent,
      {
        type: "text",
        text: `Build this web page: ${prompt}

Requirements:
- ONE self-contained HTML file; all CSS in <style>, all JS at the end of <body>
- External assets only via CDN (Google Fonts, Tailwind, icon libraries)
- Realistic, specific copy written for the actual topic — no lorem ipsum
- Responsive mobile-first layout; semantic HTML; alt text; visible focus styles
- Interactive where it makes sense: working nav, hover/active states, forms with validation feedback, sliders/carousels, scroll effects
- Cohesive design system: CSS custom properties for colors/spacing, consistent type scale, generous whitespace`
      }
    ];

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Transfer-Encoding', 'chunked');
    // Prevent Node/Railway from closing the socket before Claude finishes.
    // Railway's default gateway timeout is 30s; this keeps the TCP connection
    // alive for up to 5 minutes so long generations are never cut off.
    res.socket?.setTimeout(300000);
    req.socket?.setTimeout(300000);

    // Keep-alive ping: write an HTML comment every 15 seconds so Railway's
    // load balancer sees activity and doesn't close the idle connection.
    // The frontend strips these out during chunk cleaning (<!-- ... --> is
    // ignored by the browser even if a stray one leaks through).
    const keepAlive = setInterval(() => {
      if (!res.writableEnded) {
        res.write('<!-- ka -->');
      }
    }, 15000);

    const stream = await anthropic.messages.stream({
      model: MODEL,
      max_tokens: 8000,
      system: QUALITY_SYSTEM,
      messages: [
        {
          role: 'user',
          content: content
        }
        // ✅ FIX: Removed assistant prefill { role: 'assistant', content: '<!DOCTYPE html>' }
        // Claude 4.x and 5.x do not support assistant prefill.
        // The doctype instruction is now in the system prompt above.
      ]
    });

    for await (const chunk of stream) {
      if (chunk.type === 'content_block_delta' && 
          chunk.delta.type === 'text_delta') {
        res.write(chunk.delta.text);
      }
    }

    // Wait for the stream to fully complete before signalling done.
    // This ensures the final chunk is flushed before [DONE] is written.
    await stream.finalMessage();

    clearInterval(keepAlive);
    res.write('\n[DONE]');
    res.end();

    console.log('✅ Code generation complete');

  } catch (error) {
    console.error('❌ Generation error:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to generate code' 
    });
  }
});

// =====================
// Generate from Project ZIP
// =====================
app.post('/generate-from-project', 
  upload.fields([{ name: 'projectZip', maxCount: 4 }, { name: 'images', maxCount: 10 }]), 
  async (req, res) => {
    try {
      const prompt = req.body.prompt || '';
      const zipFiles = req.files?.projectZip || [];
      const imageFiles = req.files?.images || [];

      console.log(`📦 Processing ${zipFiles.length} ZIP file(s) with prompt: "${prompt}"`);

      if (zipFiles.length === 0) {
        return res.status(400).json({ error: 'No ZIP files provided' });
      }

      let combinedProjectStructure = '';
      let allFiles = [];

      zipFiles.forEach((zipFile, index) => {
        const { projectStructure, files } = extractZipContents(zipFile.buffer);
        combinedProjectStructure += `\n\n=== PROJECT ${index + 1}: ${zipFile.originalname} ===\n${projectStructure}`;
        allFiles = [...allFiles, ...files];
      });

      const imageContent = await processImages(imageFiles);

      const content = [
        ...imageContent,
        {
          type: "text",
          text: `You are a senior full-stack developer. I'm providing you with existing project code and need your expert help.

PROJECT CODE:
${combinedProjectStructure}

USER REQUEST:
${prompt}

CRITICAL INSTRUCTIONS:
1. Carefully analyze the existing code structure and architecture
2. Understand the current implementation patterns and conventions
3. Implement the requested changes/features professionally
4. Return the COMPLETE, UPDATED code for ALL modified files
5. Maintain consistency with existing code style and structure
6. Add clear comments explaining your changes
7. Ensure backward compatibility unless specifically asked to break it
8. Fix any bugs you notice while implementing the changes
9. Follow best practices and modern standards

OUTPUT FORMAT:
For each file you modify or create, use this EXACT format:

=== path/to/file.ext ===
[complete file content here]

IMPORTANT:
- Include the full file path in the header
- Provide the COMPLETE file content, not just changes
- Separate each file with the === header
- Include ALL files that need to be modified or created
- Do NOT include explanations outside of code comments
- Start directly with the first === header`
        }
      ];

      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Transfer-Encoding', 'chunked');

      res.write(`FILE_STRUCTURE:${JSON.stringify(allFiles)}\n\n`);

      const stream = await anthropic.messages.stream({
        model: MODEL,
        max_tokens: 16000,
        messages: [{
          role: 'user',
          content: content
        }]
      });

      for await (const chunk of stream) {
        if (chunk.type === 'content_block_delta' && 
            chunk.delta.type === 'text_delta') {
          const text = chunk.delta.text;
          res.write(text);
        }
      }

      res.write('\n[DONE]');
      res.end();

      console.log('✅ Project upgrade complete');

    } catch (error) {
      console.error('❌ Project processing error:', error);
      res.status(500).json({ 
        error: error.message || 'Failed to process project' 
      });
    }
  }
);

// =====================
// Health Check
// =====================
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    hasApiKey: !!process.env.ANTHROPIC_API_KEY,
    model: MODEL
  });
});

// =====================
// Start Server
// =====================
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  console.log(`🤖 Model: ${MODEL}`);

  if (process.env.ANTHROPIC_API_KEY) {
    console.log('✅ Anthropic API key configured');
  } else {
    console.log('⚠️  WARNING: ANTHROPIC_API_KEY not set in .env file');
  }
});