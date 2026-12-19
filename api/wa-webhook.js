// ==========================================
// FILE: /api/wa-webhook.js
// Webhook MPWA WhatsApp untuk kontrol Admin langsung dari WhatsApp pribadi:
// - Cek & ACC pesanan (pending / acc ORD-XXXXXXXX)
// - Kelola sheet Produk_Komisi (produk / tambah produk / ubah harga / hapus produk)
// - Tambah akses CPNS (cpns | email | nama | wa)
//
// Environment Variables di Vercel:
//   APPS_SCRIPT_URL   : URL Web App Apps Script (/exec)
//   ADMIN_KEY         : Kunci Admin Apps Script
//   ADMIN_WA_NUMBERS  : Nomor WA admin yang diizinkan (pisahkan koma, misal: 62812xxxx)
//   MPWA_API_KEY      : API key MPWA
//   MPWA_SENDER       : Nomor device sender MPWA (misal: 6282252009575)
//   MPWA_URL          : (Opsional) Base URL MPWA, default https://ai.appsheetindonesia.my.id
// ==========================================

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch (_) {
      return {};
    }
  }
  return req.body;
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
  return res.ok;
}

function buildMenuText() {
  return (
    '🤖 *Menu Admin Diginus Store*\n\n' +
    '📦 *Pesanan:*\n' +
    '• `pending` — Lihat pesanan menunggu verifikasi\n' +
    '• `acc ORD-XXXXXXXX` — ACC pesanan & kirim Kuitansi PDF\n\n' +
    '🛍️ *Kelola Produk_Komisi:*\n' +
    '• `produk` — Lihat semua produk & harga\n' +
    '• `tambah produk | Nama | Harga | Komisi | Laba | Durasi`\n' +
    '• `ubah harga | Nama | HargaBaru`\n' +
    '• `hapus produk | Nama`\n\n' +
    '📚 *Akses CPNS:*\n' +
    '• `cpns | email@gmail.com | Nama | NoWA`'
  );
}

module.exports = async function handler(req, res) {
  if (req.method === 'GET') {
    return res.status(200).json({ status: 'OK', message: 'Diginus Store WA Webhook aktif.' });
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ status: 'ERROR', message: 'Method tidak diizinkan.' });
  }

  const WEBAPP_URL = process.env.APPS_SCRIPT_URL;
  const ADMIN_KEY = process.env.ADMIN_KEY;
  const ADMIN_WA_RAW = process.env.ADMIN_WA_NUMBERS || '';
  const MPWA_URL = process.env.MPWA_URL || 'https://ai.appsheetindonesia.my.id';
  const MPWA_API_KEY = process.env.MPWA_API_KEY;
  const MPWA_SENDER = process.env.MPWA_SENDER;

  if (!WEBAPP_URL || !ADMIN_KEY || !ADMIN_WA_RAW.trim()) {
    return res.status(200).json({ status: 'ignored', reason: 'ENV_NOT_CONFIGURED' });
  }

  const body = parseBody(req);
  const rawMessage = String(body.message || body.text || '').trim();
  const rawFrom = body.participant || body.from || body.number || body.sender || '';
  const senderWa = normalizeWaNumber(rawFrom);

  const allowedSet = new Set(
    ADMIN_WA_RAW.split(/[\s,;]+/).map(normalizeWaNumber).filter(Boolean)
  );

  // Tolak diam-diam jika pengirim bukan WA Admin terdaftar
  if (!senderWa || !allowedSet.has(senderWa) || !rawMessage) {
    return res.status(200).json({ status: 'ignored' });
  }

  // Abaikan pesan dari grup kecuali pengirimnya jelas bukan balasan sistem
  const replyTarget = String(body.from || '').includes('@g.us') ? body.from : senderWa;
  const lower = rawMessage.toLowerCase();

  let replyText = '';

  try {
    if (lower === 'menu' || lower === '/menu' || lower === 'help' || lower === 'bantuan') {
      replyText = buildMenuText();
    } else if (lower === 'pending' || lower === 'cek pending' || lower === 'order pending') {
      const data = await callGAS(WEBAPP_URL, 'adminListPendingOrders', { kunciAdmin: ADMIN_KEY });
      if (data.status !== 'SUCCESS') {
        replyText = '❌ ' + (data.message || 'Gagal mengambil pesanan pending.');
      } else if (!data.orders || data.orders.length === 0) {
        replyText = '✅ Tidak ada pesanan yang menunggu verifikasi.';
      } else {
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
        replyText = `⏳ *Pesanan Menunggu Verifikasi (${data.orders.length})*\n\n` + lines.join('\n\n');
      }
    } else if (/^acc\s+#?[a-z0-9-]+$/i.test(rawMessage)) {
      const match = rawMessage.match(/^acc\s+#?([a-z0-9-]+)$/i);
      const idPesanan = match ? match[1].toUpperCase() : '';
      const data = await callGAS(WEBAPP_URL, 'adminAccOrderById', {
        kunciAdmin: ADMIN_KEY,
        idPesanan
      });
      replyText = (data.status === 'SUCCESS' ? '✅ ' : '❌ ') + (data.message || 'Gagal memproses ACC.');
    } else if (lower === 'produk' || lower === 'list produk' || lower === 'cek produk') {
      const data = await callGAS(WEBAPP_URL, 'adminListProdukKomisi', { kunciAdmin: ADMIN_KEY });
      if (data.status !== 'SUCCESS') {
        replyText = '❌ ' + (data.message || 'Gagal membaca Produk_Komisi.');
      } else if (!data.list || data.list.length === 0) {
        replyText = 'Belum ada produk di sheet Produk_Komisi.';
      } else {
        const lines = data.list.map((p, idx) =>
          `${idx + 1}. *${p.nama}*\n` +
          `   Harga: ${formatRupiah(p.harga)} | Komisi: ${formatRupiah(p.komisi)} | Laba: ${formatRupiah(p.laba)} | Durasi: ${p.durasi} hr`
        );
        replyText = `🛍️ *Daftar Produk_Komisi (${data.list.length})*\n\n` + lines.join('\n\n');
      }
    } else if (/^(tambah|edit|update|upsert)\s+produk\s*\|/i.test(rawMessage)) {
      const parts = rawMessage.split('|').map(s => s.trim());
      // format: tambah produk | Nama | Harga | Komisi | Laba | Durasi
      const nama = parts[1] || '';
      const harga = parseNumberInput(parts[2]);
      const komisi = parseNumberInput(parts[3]);
      const laba = parseNumberInput(parts[4]);
      const durasi = parseNumberInput(parts[5]);

      if (!nama || harga === undefined) {
        replyText = '⚠️ Format salah.\nGunakan:\n`tambah produk | Nama Produk | Harga | Komisi | Laba | Durasi`';
      } else {
        const data = await callGAS(WEBAPP_URL, 'adminUpsertProdukKomisi', {
          kunciAdmin: ADMIN_KEY,
          nama,
          harga,
          komisi,
          laba,
          durasi
        });
        replyText = (data.status === 'SUCCESS' ? '✅ ' : '❌ ') + (data.message || 'Gagal menyimpan produk.');
      }
    } else if (/^ubah\s+harga\s*\|/i.test(rawMessage)) {
      const parts = rawMessage.split('|').map(s => s.trim());
      const nama = parts[1] || '';
      const harga = parseNumberInput(parts[2]);
      if (!nama || harga === undefined) {
        replyText = '⚠️ Format salah.\nGunakan:\n`ubah harga | Nama Produk | HargaBaru`';
      } else {
        const data = await callGAS(WEBAPP_URL, 'adminUpsertProdukKomisi', {
          kunciAdmin: ADMIN_KEY,
          nama,
          harga
        });
        replyText = (data.status === 'SUCCESS' ? '✅ ' : '❌ ') + (data.message || 'Gagal mengubah harga.');
      }
    } else if (/^hapus\s+produk\s*\|/i.test(rawMessage)) {
      const parts = rawMessage.split('|').map(s => s.trim());
      const nama = parts[1] || '';
      if (!nama) {
        replyText = '⚠️ Format salah. Gunakan: `hapus produk | Nama Produk`';
      } else {
        const data = await callGAS(WEBAPP_URL, 'adminDeleteProdukKomisi', {
          kunciAdmin: ADMIN_KEY,
          nama
        });
        replyText = (data.status === 'SUCCESS' ? '✅ ' : '❌ ') + (data.message || 'Gagal menghapus produk.');
      }
    } else if (/^cpns\s*\|/i.test(rawMessage)) {
      const parts = rawMessage.split('|').map(s => s.trim());
      const email = (parts[1] || '').toLowerCase();
      const nama = parts[2] || '';
      const wa = parts[3] || '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        replyText = '⚠️ Email tidak valid. Format:\n`cpns | email@gmail.com | Nama | NoWA`';
      } else {
        const data = await callGAS(WEBAPP_URL, 'cpnsAdminAdd', {
          kunciAdmin: ADMIN_KEY,
          emails: [email],
          nama,
          wa,
          catatan: 'Via WA Admin Bot',
          portalUrl: 'https://diginusstore.vercel.app/cpns.html'
        });
        replyText = (data.status === 'SUCCESS' ? '✅ ' : '❌ ') + (data.message || 'Gagal menambah akses CPNS.');
      }
    } else {
      // Tidak membalas pesan biasa yang bukan perintah bot agar chat normal tetap nyaman
      return res.status(200).json({ status: 'ignored_non_command' });
    }
  } catch (err) {
    replyText = '❌ Terjadi kesalahan server: ' + (err && err.message ? err.message : String(err));
  }

  if (replyText) {
    await sendMpwaMessage(MPWA_URL, MPWA_API_KEY, MPWA_SENDER, replyTarget, replyText).catch(() => {});
  }

  return res.status(200).json({ status: true });
};
