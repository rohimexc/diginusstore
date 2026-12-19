// ==========================================
// FILE: /api/wa-webhook.js
// Bot Admin WhatsApp Diginus Store (Hybrid: Command Cepat + AI Natural Language)
// Mendukung Meta Muse API / OpenAI-compatible (/chat/completions) & Google Gemini API.
//
// Environment Variables di Vercel:
//   APPS_SCRIPT_URL   : URL Web App Apps Script (/exec)
//   ADMIN_KEY         : Kunci Admin Apps Script
//   ADMIN_WA_NUMBERS  : Nomor WA admin yang diizinkan (pisahkan koma, misal: 62812xxxx)
//   MPWA_API_KEY      : API key MPWA
//   MPWA_SENDER       : Nomor device sender MPWA (misal: 6282252009575)
//   MPWA_URL          : (Opsional) Base URL MPWA, default https://ai.appsheetindonesia.my.id
//
// Variabel AI (untuk bahasa alami bebas via WhatsApp):
//   AI_API_KEY        : API Key dari Meta Muse API / Gemini / OpenAI
//   AI_PROVIDER       : (Opsional) 'openai' (untuk Muse/OpenAI/Groq) atau 'gemini'
//   AI_API_URL        : (Opsional) Default Muse: https://api.meta.ai/v1/chat/completions
//   AI_MODEL          : (Opsional) Misal 'muse-spark-1.3' / 'muse-ember-1.1' atau 'gemini-2.5-flash'
// ==========================================

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    const trimmed = req.body.trim();
    if (!trimmed) return {};
    try {
      return JSON.parse(trimmed);
    } catch (_) {
      try {
        return Object.fromEntries(new URLSearchParams(trimmed));
      } catch (_) {
        return {};
      }
    }
  }
  return req.body;
}

function extractIncomingMessage(body) {
  const m = body.message !== undefined ? body.message : (body.text ?? body.msg ?? body.body ?? body.data?.message);
  if (typeof m === 'string') return m.trim();
  if (m && typeof m === 'object') {
    return String(
      m.conversation ||
      m.extendedTextMessage?.text ||
      m.imageMessage?.caption ||
      m.text ||
      ''
    ).trim();
  }
  return '';
}

function extractIncomingSender(body, deviceNumber) {
  const deviceNorm = normalizeWaNumber(deviceNumber || body.device || '');
  const candidates = [
    body.participantPn,
    body.senderPn,
    body.remoteJidAlt,
    body.key?.remoteJidAlt,
    body.key?.participantPn,
    body.participant,
    body.from,
    body.number,
    body.phone,
    body.chatId,
    body.data?.from,
    body.key?.remoteJid,
    body.sender
  ];

  for (const cand of candidates) {
    if (!cand) continue;
    const str = String(cand);
    if (str.includes('@lid')) continue; // Lewati ID internal @lid jika ada nomor asli
    const norm = normalizeWaNumber(str);
    if (norm && norm !== deviceNorm) return { raw: str, norm };
  }

  for (const cand of candidates) {
    if (!cand) continue;
    const norm = normalizeWaNumber(cand);
    if (norm) return { raw: String(cand), norm };
  }
  return { raw: '', norm: '' };
}

function normalizeWaNumber(raw) {
  const str = String(raw || '').split('@')[0].replace(/\D/g, '');
  if (!str) return '';
  if (str.startsWith('0')) return '62' + str.slice(1);
  if (str.startsWith('8')) return '62' + str;
  return str;
}

function formatRupiah(num) {
  return 'Rp' + Number(num || 0).toLocaleString('id-ID');
}

function parseNumberInput(val) {
  if (val === undefined || val === null || val === '') return undefined;
  const cleaned = String(val).replace(/[^0-9-]/g, '');
  return cleaned === '' ? undefined : Number(cleaned);
}

async function callGAS(webappUrl, action, payload) {
  const res = await fetch(webappUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, payload })
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (_) {
    throw new Error('Respons Apps Script tidak valid.');
  }
}

async function sendMpwaMessage(mpwaUrl, apiKey, sender, targetNumber, message) {
  if (!apiKey || !sender || !targetNumber) return false;
  const res = await fetch(`${mpwaUrl.replace(/\/$/, '')}/send-message`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      sender: sender,
      number: targetNumber,
      message: message,
      footer: 'Diginus Store Admin Bot'
    })
  });
  const resText = await res.text().catch(() => '');
  console.log('[WA-WEBHOOK] MPWA send-message:', res.status, resText.slice(0, 200));
  return res.ok;
}

function buildMenuText() {
  return (
    '🤖 *Admin Bot Diginus Store*\n\n' +
    'Anda bisa chat *bahasa bebas* (contoh: _"Cek pesanan pending"_, _"ACC punya Budi"_, _"Naikkan harga Canva Pro jadi 30rb"_) atau pakai perintah cepat:\n\n' +
    '📦 *Pesanan:*\n' +
    '• `pending` — Lihat pesanan menunggu verifikasi\n' +
    '• `acc ORD-XXXXXXXX` — ACC pesanan & kirim Kuitansi PDF\n\n' +
    '🛍️ *Produk_Komisi:*\n' +
    '• `produk` — Lihat semua produk & harga\n' +
    '• `tambah produk | Nama | Harga | Komisi | Laba | Durasi`\n' +
    '• `ubah harga | Nama | HargaBaru`\n' +
    '• `hapus produk | Nama`\n\n' +
    '📚 *Akses CPNS:*\n' +
    '• `cpns | email@gmail.com | Nama | NoWA`'
  );
}

// ==========================================
// DEFINISI TOOL UNTUK AI AGENT
// ==========================================
const AI_TOOLS = [
  {
    name: 'list_pending_orders',
    description: 'Mengambil daftar pesanan yang berstatus Menunggu Verifikasi beserta ID Pesanan, nama customer, email, WA, produk, total harga, reseller, dan link bukti transfer.',
    parameters: {
      type: 'object',
      properties: {}
    }
  },
  {
    name: 'acc_order',
    description: 'Menyetujui (ACC) satu pesanan berdasarkan ID Pesanan (contoh ORD-A1B2C3D4). Otomatis membagi komisi reseller dan mengirim Kuitansi PDF ke Email dan WhatsApp pembeli.',
    parameters: {
      type: 'object',
      properties: {
        idPesanan: { type: 'string', description: 'ID Pesanan persis, misal ORD-A1B2C3D4' }
      },
      required: ['idPesanan']
    }
  },
  {
    name: 'list_produk_komisi',
    description: 'Mengambil seluruh daftar produk dari sheet Produk_Komisi (nama, harga, komisi reseller, laba diginus, durasi hari).',
    parameters: {
      type: 'object',
      properties: {}
    }
  },
  {
    name: 'upsert_produk_komisi',
    description: 'Menambah produk baru atau mengubah harga, komisi reseller, laba diginus, atau durasi hari pada produk yang sudah ada di sheet Produk_Komisi.',
    parameters: {
      type: 'object',
      properties: {
        nama: { type: 'string', description: 'Nama produk (gunakan nama persis jika mengedit produk yang ada)' },
        namaLama: { type: 'string', description: 'Opsional: isi nama produk lama jika ingin mengganti nama produk' },
        harga: { type: 'number', description: 'Harga jual dalam angka Rupiah penuh (misal 25000, bukan 25)' },
        komisi: { type: 'number', description: 'Komisi reseller dalam Rupiah' },
        laba: { type: 'number', description: 'Keuntungan bersih Diginus dalam Rupiah' },
        durasi: { type: 'number', description: 'Durasi paket dalam hari (0 jika sekali beli / tanpa durasi)' }
      },
      required: ['nama']
    }
  },
  {
    name: 'delete_produk_komisi',
    description: 'Menghapus produk dari sheet Produk_Komisi berdasarkan nama produk.',
    parameters: {
      type: 'object',
      properties: {
        nama: { type: 'string', description: 'Nama produk persis yang akan dihapus' }
      },
      required: ['nama']
    }
  },
  {
    name: 'cpns_add_email',
    description: 'Mendaftarkan email pembeli ke Portal E-Book CPNS dan otomatis mengirim notifikasi akses ke email serta WhatsApp jika nomor WA diberikan.',
    parameters: {
      type: 'object',
      properties: {
        email: { type: 'string', description: 'Alamat email pembeli' },
        nama: { type: 'string', description: 'Nama pembeli (opsional)' },
        wa: { type: 'string', description: 'Nomor WhatsApp pembeli (opsional)' }
      },
      required: ['email']
    }
  }
];

const SYSTEM_PROMPT = [
  'Anda adalah Asisten Admin AI resmi untuk Diginus Store di WhatsApp.',
  'Anda membantu pemilik toko mengecek & meng-ACC pesanan, mengelola sheet Produk_Komisi, dan mendaftarkan akses E-Book CPNS.',
  'ATURAN WAJIB:',
  '1. Selalu gunakan tool untuk membaca atau mengubah data nyata. Jangan pernah mengarang ID Pesanan, harga, atau hasil ACC.',
  '2. Jika admin meminta ACC pesanan menyebut nama pelanggan (bukan ID ORD-...), panggil list_pending_orders terlebih dahulu untuk mencocokkan ID Pesanan yang tepat. Jika hanya ada 1 pesanan cocok dan admin jelas meminta ACC, langsung panggil acc_order. Jika ada lebih dari 1 kandidat yang mirip, tanyakan ke admin ID mana yang dimaksud.',
  '3. Jika admin ingin mengubah harga/komisi/durasi atau menghapus produk dengan nama pendek/tidak persis, panggil list_produk_komisi dulu untuk memastikan nama produk yang persis sebelum memanggil upsert_produk_komisi atau delete_produk_komisi.',
  '4. Konversi nominal bahasa Indonesia seperti "25rb" = 25000, "1,5jt" = 1500000 menjadi angka Rupiah penuh.',
  '5. KHUSUS `cpns_add_email`: wajib periksa field `emailSentCount`, `emailError`, `waSent`, `waTarget`, dan `waError` dari hasil tool! DILARANG keras mengaku Email atau WhatsApp berhasil terkirim jika `emailSentCount == 0` atau `waSent == false` — jelaskan alasan/error sebenarnya (`emailError` / `waError`, atau nomor WA belum ada) secara jujur.',
  '6. Balas ringkas, jelas, dan rapi dengan format WhatsApp (*tebal*, poin) dalam bahasa Indonesia.'
].join('\n');

async function executeToolCall(webappUrl, adminKey, name, args) {
  args = args || {};
  if (name === 'list_pending_orders') {
    return callGAS(webappUrl, 'adminListPendingOrders', { kunciAdmin: adminKey });
  }
  if (name === 'acc_order') {
    return callGAS(webappUrl, 'adminAccOrderById', {
      kunciAdmin: adminKey,
      idPesanan: String(args.idPesanan || '').trim()
    });
  }
  if (name === 'list_produk_komisi') {
    return callGAS(webappUrl, 'adminListProdukKomisi', { kunciAdmin: adminKey });
  }
  if (name === 'upsert_produk_komisi') {
    return callGAS(webappUrl, 'adminUpsertProdukKomisi', {
      kunciAdmin: adminKey,
      nama: args.nama,
      namaLama: args.namaLama,
      harga: args.harga,
      komisi: args.komisi,
      laba: args.laba,
      durasi: args.durasi
    });
  }
  if (name === 'delete_produk_komisi') {
    return callGAS(webappUrl, 'adminDeleteProdukKomisi', {
      kunciAdmin: adminKey,
      nama: args.nama
    });
  }
  if (name === 'cpns_add_email') {
    return callGAS(webappUrl, 'cpnsAdminAdd', {
      kunciAdmin: adminKey,
      emails: [String(args.email || '').trim().toLowerCase()],
      nama: String(args.nama || '').trim(),
      wa: String(args.wa || '').trim(),
      catatan: 'Via AI WA Bot',
      forceNotify: true,
      portalUrl: 'https://diginusstore.vercel.app/cpns.html'
    });
  }
  return { status: 'ERROR', message: `Tool ${name} tidak dikenal.` };
}

// ==========================================
// AI RUNNER: META MUSE / OPENAI-COMPATIBLE
// ==========================================
async function runOpenAiStyleAgent({ apiUrl, apiKey, model, userMessage, webappUrl, adminKey }) {
  const endpoint = apiUrl || 'https://api.meta.ai/v1/chat/completions';
  const modelName = model || 'muse-ember-1.1';
  const tools = AI_TOOLS.map(t => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters
    }
  }));

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: userMessage }
  ];

  for (let step = 0; step < 5; step++) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: modelName,
        messages,
        tools,
        tool_choice: 'auto',
        temperature: 0.2
      })
    });

    const data = await res.json();
    if (!res.ok || data.error) {
      const errMsg = (data.error && data.error.message) || `AI HTTP ${res.status}`;
      throw new Error(errMsg);
    }

    const choice = data.choices && data.choices[0];
    const msg = choice && choice.message;
    if (!msg) throw new Error('Respons AI kosong.');

    messages.push(msg);

    if (!msg.tool_calls || msg.tool_calls.length === 0) {
      return String(msg.content || '').trim() || 'Selesai diproses.';
    }

    for (const tc of msg.tool_calls) {
      const fnName = tc.function && tc.function.name;
      let fnArgs = {};
      try {
        fnArgs = tc.function && tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch (_) {}

      const toolResult = await executeToolCall(webappUrl, adminKey, fnName, fnArgs);
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(toolResult)
      });
    }
  }

  return 'Maaf, permintaan terlalu kompleks. Coba bagi menjadi perintah yang lebih singkat.';
}

// ==========================================
// AI RUNNER: GOOGLE GEMINI API (AI Studio & Vertex Express)
// ==========================================
async function callGeminiEndpoint(endpoint, apiKey, bodyObj, useHeaderKey) {
  const headers = { 'Content-Type': 'application/json' };
  let targetUrl = endpoint;
  if (useHeaderKey) {
    headers['x-goog-api-key'] = apiKey;
  } else {
    targetUrl = endpoint.includes('?')
      ? `${endpoint}&key=${encodeURIComponent(apiKey)}`
      : `${endpoint}?key=${encodeURIComponent(apiKey)}`;
  }

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(bodyObj)
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok && !data.error, status: res.status, data };
}

async function runGeminiAgent({ apiUrl, apiKey, model, userMessage, webappUrl, adminKey }) {
  const modelName = model || 'gemini-2.5-flash';
  const aiStudioUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
  const vertexExpressUrl = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(modelName)}:generateContent`;

  let activeEndpoint = apiUrl ? apiUrl.replace(/\/$/, '') : (apiKey.startsWith('AQ.') ? vertexExpressUrl : aiStudioUrl);
  let useHeaderKey = activeEndpoint.includes('aiplatform.googleapis.com');

  const contents = [{ role: 'user', parts: [{ text: userMessage }] }];
  const functionDeclarations = AI_TOOLS.map(t => ({
    name: t.name,
    description: t.description,
    parameters: t.parameters
  }));

  for (let step = 0; step < 5; step++) {
    const payload = {
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents,
      tools: [{ functionDeclarations }],
      generationConfig: { temperature: 0.2 }
    };

    let result = await callGeminiEndpoint(activeEndpoint, apiKey, payload, useHeaderKey);

    // Fallback otomatis untuk key AQ. antara Vertex Express & AI Studio
    if (!result.ok && !apiUrl && step === 0 && apiKey.startsWith('AQ.')) {
      activeEndpoint = aiStudioUrl;
      useHeaderKey = false;
      result = await callGeminiEndpoint(activeEndpoint, apiKey, payload, false);
    }

    if (!result.ok) {
      const errMsg = (result.data.error && result.data.error.message) || `Gemini HTTP ${result.status}`;
      throw new Error(errMsg);
    }

    const data = result.data;
    const candidate = data.candidates && data.candidates[0];
    const parts = (candidate && candidate.content && candidate.content.parts) || [];
    if (parts.length === 0) throw new Error('Respons Gemini kosong.');

    contents.push({ role: 'model', parts });

    const callParts = parts.filter(p => p.functionCall);
    if (callParts.length === 0) {
      const text = parts.map(p => p.text || '').join('').trim();
      return text || 'Selesai diproses.';
    }

    const responseParts = [];
    for (const cp of callParts) {
      const fc = cp.functionCall;
      const toolResult = await executeToolCall(webappUrl, adminKey, fc.name, fc.args || {});
      responseParts.push({
        functionResponse: {
          name: fc.name,
          response: toolResult
        }
      });
    }
    contents.push({ role: 'user', parts: responseParts });
  }

  return 'Maaf, permintaan terlalu kompleks. Coba bagi menjadi perintah yang lebih singkat.';
}

async function runNaturalLanguageAI(userMessage, webappUrl, adminKey) {
  const apiKey = process.env.AI_API_KEY;
  if (!apiKey) {
    return (
      '⚠️ Mode bahasa bebas AI belum aktif karena `AI_API_KEY` belum diisi di Environment Variables Vercel.\n\n' +
      'Sementara ini, Anda bisa memakai perintah cepat berikut:\n\n' +
      buildMenuText()
    );
  }

  const aiUrl = process.env.AI_API_URL || '';
  const aiModel = process.env.AI_MODEL || '';
  const providerHint = String(process.env.AI_PROVIDER || '').trim().toLowerCase();

  const useGemini =
    providerHint === 'gemini' ||
    aiUrl.includes('googleapis.com') ||
    (!providerHint && !aiUrl && (aiModel.startsWith('gemini') || apiKey.startsWith('AIza') || apiKey.startsWith('AQ.')));

  if (useGemini) {
    return runGeminiAgent({ apiUrl: aiUrl, apiKey, model: aiModel, userMessage, webappUrl, adminKey });
  }
  return runOpenAiStyleAgent({ apiUrl: aiUrl, apiKey, model: aiModel, userMessage, webappUrl, adminKey });
}

// ==========================================
// FAST COMMAND PARSER (0 LATENCY AI)
// ==========================================
async function tryFastCommand(rawMessage, webappUrl, adminKey) {
  const lower = rawMessage.toLowerCase();

  if (lower === 'menu' || lower === '/menu' || lower === 'help' || lower === 'bantuan') {
    return buildMenuText();
  }

  if (lower === 'pending' || lower === 'cek pending' || lower === 'order pending') {
    const data = await callGAS(webappUrl, 'adminListPendingOrders', { kunciAdmin: adminKey });
    if (data.status !== 'SUCCESS') {
      return '❌ ' + (data.message || 'Gagal mengambil pesanan pending.');
    }
    if (!data.orders || data.orders.length === 0) {
      return '✅ Tidak ada pesanan yang menunggu verifikasi.';
    }
    const lines = data.orders.slice(0, 15).map((o, idx) => {
      const itemStr = (o.items || []).map(it => `${it.produk} x${it.qty}`).join(', ');
      return (
        `${idx + 1}. *${o.idPesanan}* — ${o.nama}\n` +
        `   📦 ${itemStr}\n` +
        `   💰 ${formatRupiah(o.total)} | Reseller: ${o.reseller}\n` +
        (o.bukti ? `   🧾 Bukti: ${o.bukti}\n` : '') +
        `   👉 Balas: \`acc ${o.idPesanan}\``
      );
    });
    return `⏳ *Pesanan Menunggu Verifikasi (${data.orders.length})*\n\n` + lines.join('\n\n');
  }

  if (/^acc\s+#?[a-z0-9-]+$/i.test(rawMessage)) {
    const match = rawMessage.match(/^acc\s+#?([a-z0-9-]+)$/i);
    const idPesanan = match ? match[1].toUpperCase() : '';
    const data = await callGAS(webappUrl, 'adminAccOrderById', {
      kunciAdmin: adminKey,
      idPesanan
    });
    return (data.status === 'SUCCESS' ? '✅ ' : '❌ ') + (data.message || 'Gagal memproses ACC.');
  }

  if (lower === 'produk' || lower === 'list produk' || lower === 'cek produk') {
    const data = await callGAS(webappUrl, 'adminListProdukKomisi', { kunciAdmin: adminKey });
    if (data.status !== 'SUCCESS') {
      return '❌ ' + (data.message || 'Gagal membaca Produk_Komisi.');
    }
    if (!data.list || data.list.length === 0) {
      return 'Belum ada produk di sheet Produk_Komisi.';
    }
    const lines = data.list.map((p, idx) =>
      `${idx + 1}. *${p.nama}*\n` +
      `   Harga: ${formatRupiah(p.harga)} | Komisi: ${formatRupiah(p.komisi)} | Laba: ${formatRupiah(p.laba)} | Durasi: ${p.durasi} hr`
    );
    return `🛍️ *Daftar Produk_Komisi (${data.list.length})*\n\n` + lines.join('\n\n');
  }

  if (/^(tambah|edit|update|upsert)\s+produk\s*\|/i.test(rawMessage)) {
    const parts = rawMessage.split('|').map(s => s.trim());
    const nama = parts[1] || '';
    const harga = parseNumberInput(parts[2]);
    const komisi = parseNumberInput(parts[3]);
    const laba = parseNumberInput(parts[4]);
    const durasi = parseNumberInput(parts[5]);

    if (!nama || harga === undefined) {
      return '⚠️ Format salah.\nGunakan:\n`tambah produk | Nama Produk | Harga | Komisi | Laba | Durasi`';
    }
    const data = await callGAS(webappUrl, 'adminUpsertProdukKomisi', {
      kunciAdmin: adminKey,
      nama,
      harga,
      komisi,
      laba,
      durasi
    });
    return (data.status === 'SUCCESS' ? '✅ ' : '❌ ') + (data.message || 'Gagal menyimpan produk.');
  }

  if (/^ubah\s+harga\s*\|/i.test(rawMessage)) {
    const parts = rawMessage.split('|').map(s => s.trim());
    const nama = parts[1] || '';
    const harga = parseNumberInput(parts[2]);
    if (!nama || harga === undefined) {
      return '⚠️ Format salah.\nGunakan:\n`ubah harga | Nama Produk | HargaBaru`';
    }
    const data = await callGAS(webappUrl, 'adminUpsertProdukKomisi', {
      kunciAdmin: adminKey,
      nama,
      harga
    });
    return (data.status === 'SUCCESS' ? '✅ ' : '❌ ') + (data.message || 'Gagal mengubah harga.');
  }

  if (/^hapus\s+produk\s*\|/i.test(rawMessage)) {
    const parts = rawMessage.split('|').map(s => s.trim());
    const nama = parts[1] || '';
    if (!nama) {
      return '⚠️ Format salah. Gunakan: `hapus produk | Nama Produk`';
    }
    const data = await callGAS(webappUrl, 'adminDeleteProdukKomisi', {
      kunciAdmin: adminKey,
      nama
    });
    return (data.status === 'SUCCESS' ? '✅ ' : '❌ ') + (data.message || 'Gagal menghapus produk.');
  }

  if (/^cpns\s*\|/i.test(rawMessage)) {
    const parts = rawMessage.split('|').map(s => s.trim());
    const email = (parts[1] || '').toLowerCase();
    const nama = parts[2] || '';
    const wa = parts[3] || '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return '⚠️ Email tidak valid. Format:\n`cpns | email@gmail.com | Nama | NoWA`';
    }
    const data = await callGAS(webappUrl, 'cpnsAdminAdd', {
      kunciAdmin: adminKey,
      emails: [email],
      nama,
      wa,
      catatan: 'Via WA Admin Bot',
      forceNotify: true,
      portalUrl: 'https://diginusstore.vercel.app/cpns.html'
    });
    return (data.status === 'SUCCESS' ? '✅ ' : '❌ ') + (data.message || 'Gagal menambah akses CPNS.');
  }

  return null;
}

// ==========================================
// MAIN WEBHOOK HANDLER
// ==========================================
module.exports = async function handler(req, res) {
  const WEBAPP_URL = process.env.APPS_SCRIPT_URL;
  const ADMIN_KEY = process.env.ADMIN_KEY;
  const ADMIN_WA_RAW = process.env.ADMIN_WA_NUMBERS || '';
  const MPWA_URL = process.env.MPWA_URL || 'https://ai.appsheetindonesia.my.id';
  const MPWA_API_KEY = process.env.MPWA_API_KEY;
  const MPWA_SENDER = process.env.MPWA_SENDER;

  if (req.method === 'GET') {
    return res.status(200).json({
      status: 'OK',
      message: 'Diginus Store WA AI Webhook aktif.',
      config: {
        APPS_SCRIPT_URL: Boolean(WEBAPP_URL),
        ADMIN_KEY: Boolean(ADMIN_KEY),
        ADMIN_WA_NUMBERS: Boolean(ADMIN_WA_RAW.trim()),
        MPWA_API_KEY: Boolean(MPWA_API_KEY),
        MPWA_SENDER: Boolean(MPWA_SENDER),
        AI_API_KEY: Boolean(process.env.AI_API_KEY)
      }
    });
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ status: 'ERROR', message: 'Method tidak diizinkan.' });
  }

  if (!WEBAPP_URL || !ADMIN_KEY || !ADMIN_WA_RAW.trim()) {
    console.warn('[WA-WEBHOOK] Ignored: missing ENV', {
      hasUrl: Boolean(WEBAPP_URL),
      hasAdminKey: Boolean(ADMIN_KEY),
      hasAdminWa: Boolean(ADMIN_WA_RAW.trim())
    });
    return res.status(200).json({ status: 'ignored', reason: 'ENV_NOT_CONFIGURED' });
  }

  const body = parseBody(req);
  const rawMessage = extractIncomingMessage(body);
  const senderInfo = extractIncomingSender(body, MPWA_SENDER);
  const senderWa = senderInfo.norm;

  const allowedSet = new Set(
    ADMIN_WA_RAW.split(/[\s,;]+/).map(normalizeWaNumber).filter(Boolean)
  );

  console.log('[WA-WEBHOOK] Incoming:', {
    keys: Object.keys(body || {}),
    senderWa,
    hasMessage: Boolean(rawMessage),
    allowed: Boolean(senderWa && allowedSet.has(senderWa))
  });

  // Tolak diam-diam jika pengirim bukan WA Admin terdaftar
  if (!senderWa || !allowedSet.has(senderWa) || !rawMessage) {
    return res.status(200).json({ status: 'ignored' });
  }

  const replyTarget = String(body.from || '').includes('@g.us') ? body.from : senderWa;
  let replyText = '';

  try {
    replyText = await tryFastCommand(rawMessage, WEBAPP_URL, ADMIN_KEY);
    if (!replyText) {
      replyText = await runNaturalLanguageAI(rawMessage, WEBAPP_URL, ADMIN_KEY);
    }
  } catch (err) {
    replyText = '❌ Terjadi kesalahan: ' + (err && err.message ? err.message : String(err));
  }

  let sent = false;
  if (replyText) {
    sent = await sendMpwaMessage(MPWA_URL, MPWA_API_KEY, MPWA_SENDER, replyTarget, replyText).catch(() => false);
  }

  if (!sent && replyText) {
    return res.status(200).json({ status: true, text: replyText });
  }
  return res.status(200).json({ status: true });
};
