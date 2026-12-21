// Stdin only. Never display the key, headers or response body.
const parts = [];
for await (const part of process.stdin) parts.push(part);
const key = Buffer.concat(parts).toString('utf8').trim();
const model = process.argv[2];
if (!/^gsk_[A-Za-z0-9_-]+$/.test(key)) process.exit(2);
try {
  const r = await fetch('https://api.groq.com/openai/v1/models', {
    headers: { Authorization: 'Bearer ' + key },
    redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) {
    console.log('Groq respondio HTTP ' + r.status);
    process.exitCode = 3;
  } else {
    const body = await r.json();
    if (!Array.isArray(body.data)) process.exitCode = 4;
    else if (!body.data.some(m => m.id === model && m.active !== false)) process.exitCode = 5;
    else console.log('OK');
  }
} catch (e) {
  const code = e.cause?.code || e.name;
  console.log('Error de conexion o respuesta: ' + (/^[A-Za-z0-9_]+$/.test(code) ? code : 'desconocido'));
  process.exitCode = 6;
}
