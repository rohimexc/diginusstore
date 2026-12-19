// ==========================================
// FILE: /api/cpns-access.js
// Serverless gateway untuk Portal Akses CPNS Diginus Store.
// - Menyimpan katalog Drive ID di server (_cpns-catalog.js) agar tidak bocor di HTML publik.
// - Meneruskan verifikasi & manajemen email ke Google Apps Script (APPS_SCRIPT_URL).
// ==========================================

const CPNS_CATALOG = require('./_cpns-catalog');

// 1 sampel pilihan per folder untuk mode preview calon pembeli (tanpa login).
// ID Drive file lain tetap disensor total di server agar aman dari inspect/network snooping.
const PREVIEW_SAMPLE_IDS = new Set([
  '1qGjtXXDrS48nn0dq6Zk5PyG8ttzdzW9s', // 77 FULL EBOOK CPNS: [ 2024 - 2025 ] - FOKUS TIU SKD CPNS & KEDINASAN 2024 2025.pdf
  '1dCVu7rMDR5ETX9QbYwCUnHhn_NG2lLvy', // AL FAIZ: 1. TIU - JAWABAN PERSENTASE PECAHAN DAN DESIMAL RR.pdf
  '1RRdMrjvAIkTep22UISs6J64rfi-EB4Wj', // DHEDI R: BELA NEGARA TWK.pdf
  '1XoQb63RMY_CnmLD3RmA4jDHE2w9vjn4Y', // JADI ASN: JadiASN-PDF-03-Hitung-Cepat-Bertingkat-CPNS-2027.pdf
  '1FtfS4D0yK0TNbZzytbFIzR4bR14SKOAs', // SANG TUTOR: BARISAN BILANGAN TIU RR.pdf
  '17SFH7lWR--QbTPNx3mwyyfxS-xz85nWD'  // VIRACUN: PILAR NEGARA .pdf
]);

function buildDemoPreviewCatalog() {
  const folders = Array.isArray(CPNS_CATALOG.isi) ? CPNS_CATALOG.isi : [];
  let totalFiles = 0;
  let sampleCount = 0;

  const maskedFolders = folders.map((folder, fIdx) => {
    const files = Array.isArray(folder.isi) ? folder.isi : [];
    const maskedFiles = files.map((file, idx) => {
      totalFiles++;
      const isSample = PREVIEW_SAMPLE_IDS.has(file.id);
      if (isSample) sampleCount++;
      return {
        tipe: file.tipe || 'file',
        nama: file.nama,
        id: isSample ? file.id : `locked_${fIdx}_${idx}`,
        locked: !isSample,
        isSample
      };
    });

    return {
      tipe: folder.tipe || 'folder',
      nama: folder.nama,
      id: folder.id,
      isi: maskedFiles
    };
  });

  return {
    catalog: {
      nama_folder: CPNS_CATALOG.nama_folder,
      id_folder: CPNS_CATALOG.id_folder,
      isi: maskedFolders
    },
    meta: {
      totalFolders: maskedFolders.length,
      totalFiles,
      sampleCount
    }
  };
}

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

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function callGAS(webappUrl, action, payload) {
  const response = await fetch(webappUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, payload })
  });

  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch (_) {
    throw new Error('Respons server Apps Script tidak valid.');
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  if (req.method !== 'POST') {
    return res.status(405).json({ status: 'ERROR', message: 'Method tidak diizinkan. Gunakan POST.' });
  }

  const body = parseBody(req);
  const action = body.action;
  const payload = body.payload || {};

  if (action === 'previewCatalog') {
    const demo = buildDemoPreviewCatalog();
    return res.status(200).json({
      status: 'SUCCESS',
      mode: 'PREVIEW',
      user: { email: 'MODE PREVIEW GRATIS', nama: 'Calon Pembeli', status: 'Preview' },
      catalog: demo.catalog,
      meta: demo.meta
    });
  }

  const WEBAPP_URL = process.env.APPS_SCRIPT_URL;
  if (!WEBAPP_URL) {
    return res.status(500).json({
      status: 'ERROR',
      code: 'ENV_MISSING',
      message: 'Environment variable APPS_SCRIPT_URL belum diset di Vercel.'
    });
  }

  try {
    if (action === 'verifyEmail') {
      const email = normalizeEmail(payload.email);
      if (!isValidEmail(email)) {
        return res.status(400).json({
          status: 'ERROR',
          message: 'Format email tidak valid. Contoh: nama@gmail.com'
        });
      }

      const gasRes = await callGAS(WEBAPP_URL, 'cpnsVerifyEmail', { email });
      if (gasRes.status === 'SUCCESS') {
        return res.status(200).json({
          status: 'SUCCESS',
          message: gasRes.message || 'Akses terverifikasi.',
          user: gasRes.user || { email, nama: '', status: 'Aktif' },
          catalog: CPNS_CATALOG
        });
      }

      return res.status(200).json({
        status: 'ERROR',
        code: gasRes.code || 'ACCESS_DENIED',
        message: gasRes.message || 'Email belum terdaftar atau akses sedang dinonaktifkan.'
      });
    }

    if (action === 'adminLogin') {
      const kunciAdmin = String(payload.kunciAdmin || '').trim();
      if (!kunciAdmin) {
        return res.status(400).json({ status: 'ERROR', message: 'Kunci Admin wajib diisi.' });
      }

      const gasRes = await callGAS(WEBAPP_URL, 'cpnsAdminList', { kunciAdmin });
      if (gasRes.status === 'SUCCESS') {
        return res.status(200).json({
          status: 'SUCCESS',
          list: gasRes.list || [],
          stats: gasRes.stats || {},
          catalog: CPNS_CATALOG
        });
      }

      return res.status(200).json({
        status: 'ERROR',
        code: gasRes.code || 'ADMIN_AUTH_FAILED',
        message: gasRes.message || 'Kunci Admin salah atau handler CPNS belum dipasang di Apps Script.'
      });
    }

    if (action === 'adminAddEmails') {
      const kunciAdmin = String(payload.kunciAdmin || '').trim();
      const rawEmails = Array.isArray(payload.emails)
        ? payload.emails
        : String(payload.emails || '').split(/[\s,;]+/);

      const cleanedEmails = Array.from(
        new Set(rawEmails.map(normalizeEmail).filter(isValidEmail))
      );

      if (!kunciAdmin) {
        return res.status(400).json({ status: 'ERROR', message: 'Kunci Admin wajib diisi.' });
      }
      if (cleanedEmails.length === 0) {
        return res.status(400).json({ status: 'ERROR', message: 'Masukkan minimal 1 email yang valid.' });
      }

      const gasRes = await callGAS(WEBAPP_URL, 'cpnsAdminAdd', {
        kunciAdmin,
        emails: cleanedEmails,
        nama: String(payload.nama || '').trim(),
        catatan: String(payload.catatan || '').trim(),
        wa: String(payload.wa || '').trim(),
        portalUrl: String(payload.portalUrl || '').trim()
      });

      return res.status(200).json(gasRes);
    }

    if (action === 'adminUpdateEmail') {
      const kunciAdmin = String(payload.kunciAdmin || '').trim();
      const email = normalizeEmail(payload.email);
      const status = String(payload.status || '').trim();

      if (!kunciAdmin || !email || !status) {
        return res.status(400).json({ status: 'ERROR', message: 'Parameter tidak lengkap.' });
      }

      const gasRes = await callGAS(WEBAPP_URL, 'cpnsAdminUpdate', {
        kunciAdmin,
        email,
        status
      });

      return res.status(200).json(gasRes);
    }

    return res.status(400).json({ status: 'ERROR', message: 'Action tidak dikenali.' });
  } catch (err) {
    return res.status(500).json({
      status: 'ERROR',
      code: 'SERVER_ERROR',
      message: err && err.message ? err.message : String(err)
    });
  }
};
