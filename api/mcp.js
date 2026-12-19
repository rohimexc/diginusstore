// ==========================================
// FILE: /api/mcp.js
// Streamable HTTP MCP Server untuk Muse AI (Meta AI) atau klien MCP lainnya.
// Endpoint: https://diginusstore.vercel.app/api/mcp
//
// Header wajib:
//   Authorization: Bearer <MCP_TOKEN>  (atau x-mcp-token: <MCP_TOKEN>)
//
// Environment Variables di Vercel:
//   APPS_SCRIPT_URL : URL Web App Apps Script (/exec)
//   ADMIN_KEY       : Kunci Admin Apps Script
//   MCP_TOKEN       : Token rahasia bearer untuk autentikasi Muse AI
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

const TOOLS = [
  {
    name: 'list_pending_orders',
    description: 'Ambil daftar pesanan yang masih berstatus Menunggu Verifikasi beserta link bukti transfer dan totalnya.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'acc_order',
    description: 'Setujui (ACC) pesanan berdasarkan ID Pesanan (ORD-XXXXXXXX), bagikan komisi reseller, dan kirim Kuitansi PDF ke Email & WhatsApp pembeli.',
    inputSchema: {
      type: 'object',
      properties: {
        idPesanan: { type: 'string', description: 'ID Pesanan, contoh ORD-A1B2C3D4' }
      },
      required: ['idPesanan']
    }
  },
  {
    name: 'list_produk_komisi',
    description: 'Ambil semua daftar produk dari sheet Produk_Komisi (nama, harga, komisi reseller, laba diginus, durasi hari).',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'upsert_produk_komisi',
    description: 'Tambah produk baru atau perbarui harga/komisi/laba/durasi produk yang sudah ada di sheet Produk_Komisi.',
    inputSchema: {
      type: 'object',
      properties: {
        nama: { type: 'string', description: 'Nama produk' },
        namaLama: { type: 'string', description: 'Opsional: nama produk lama jika ingin mengubah nama produk' },
        harga: { type: 'number', description: 'Harga jual dalam Rupiah' },
        komisi: { type: 'number', description: 'Komisi reseller dalam Rupiah' },
        laba: { type: 'number', description: 'Keuntungan Diginus dalam Rupiah' },
        durasi: { type: 'number', description: 'Durasi layanan dalam hari (0 jika permanen/sekali beli)' }
      },
      required: ['nama']
    }
  },
  {
    name: 'delete_produk_komisi',
    description: 'Hapus produk dari sheet Produk_Komisi berdasarkan nama produk.',
    inputSchema: {
      type: 'object',
      properties: {
        nama: { type: 'string', description: 'Nama produk yang akan dihapus' }
      },
      required: ['nama']
    }
  }
];

function jsonRpcResult(id, result) {
  return { jsonrpc: '2.0', id: id ?? null, result };
}

function jsonRpcError(id, code, message) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ status: 'ERROR', message: 'Gunakan POST JSON-RPC 2.0.' });
  }

  const WEBAPP_URL = process.env.APPS_SCRIPT_URL;
  const ADMIN_KEY = process.env.ADMIN_KEY;
  const MCP_TOKEN = process.env.MCP_TOKEN;

  if (!WEBAPP_URL || !ADMIN_KEY || !MCP_TOKEN) {
    return res.status(500).json(jsonRpcError(null, -32000, 'ENV APPS_SCRIPT_URL, ADMIN_KEY, atau MCP_TOKEN belum diset.'));
  }

  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const altToken = String(req.headers['x-mcp-token'] || '').trim();
  const provided = bearer || altToken;

  if (!provided || provided !== MCP_TOKEN) {
    return res.status(401).json(jsonRpcError(null, -32001, 'Unauthorized: MCP token tidak valid.'));
  }

  const body = parseBody(req);
  const { id, method, params } = body;

  try {
    if (method === 'initialize') {
      return res.status(200).json(jsonRpcResult(id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'diginus-store-mcp', version: '1.0.0' }
      }));
    }

    if (method === 'notifications/initialized') {
      return res.status(204).end();
    }

    if (method === 'tools/list') {
      return res.status(200).json(jsonRpcResult(id, { tools: TOOLS }));
    }

    if (method === 'tools/call') {
      const toolName = params && params.name;
      const args = (params && params.arguments) || {};
      let gasRes;

      if (toolName === 'list_pending_orders') {
        gasRes = await callGAS(WEBAPP_URL, 'adminListPendingOrders', { kunciAdmin: ADMIN_KEY });
      } else if (toolName === 'acc_order') {
        gasRes = await callGAS(WEBAPP_URL, 'adminAccOrderById', {
          kunciAdmin: ADMIN_KEY,
          idPesanan: args.idPesanan
        });
      } else if (toolName === 'list_produk_komisi') {
        gasRes = await callGAS(WEBAPP_URL, 'adminListProdukKomisi', { kunciAdmin: ADMIN_KEY });
      } else if (toolName === 'upsert_produk_komisi') {
        gasRes = await callGAS(WEBAPP_URL, 'adminUpsertProdukKomisi', {
          kunciAdmin: ADMIN_KEY,
          nama: args.nama,
          namaLama: args.namaLama,
          harga: args.harga,
          komisi: args.komisi,
          laba: args.laba,
          durasi: args.durasi
        });
      } else if (toolName === 'delete_produk_komisi') {
        gasRes = await callGAS(WEBAPP_URL, 'adminDeleteProdukKomisi', {
          kunciAdmin: ADMIN_KEY,
          nama: args.nama
        });
      } else {
        return res.status(200).json(jsonRpcError(id, -32601, `Tool "${toolName}" tidak ditemukan.`));
      }

      return res.status(200).json(jsonRpcResult(id, {
        content: [{ type: 'text', text: JSON.stringify(gasRes, null, 2) }],
        isError: gasRes.status !== 'SUCCESS'
      }));
    }

    return res.status(200).json(jsonRpcError(id, -32601, `Method "${method}" tidak didukung.`));
  } catch (err) {
    return res.status(200).json(jsonRpcError(id, -32603, err && err.message ? err.message : String(err)));
  }
};
