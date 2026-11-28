// Antes dos testes de nuvem: o simulador do Firestore (Java) é lento nas
// primeiras requisições, e os primeiros testes a usá-lo esperavam por isso
// (28/11/2026, `docs/to-do-nuvem.md`, 9.9). Algumas gravações e leituras o
// aquecem. Nada daqui fica: o projeto `demo-aura` só existe no simulador.
const BASE = "http://127.0.0.1:8080/v1/projects/demo-aura/databases/(default)/documents";
const DONO = { Authorization: "Bearer owner" };

export default async function aquecer() {
  for (let i = 0; i < 10; i++) {
    await fetch(`${BASE}/aquecimento/a${i}`, {
      method: "PATCH",
      headers: { ...DONO, "content-type": "application/json" },
      body: JSON.stringify({ fields: { n: { integerValue: String(i) } } }),
    });
    await fetch(`${BASE}:runQuery`, {
      method: "POST",
      headers: DONO,
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "aquecimento" }] } }),
    });
  }
  await fetch(`${BASE.replace("/documents", "")}/documents`, { method: "DELETE", headers: DONO });
}
