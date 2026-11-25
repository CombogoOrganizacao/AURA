// Sobe o simulador do Firebase em Docker: `npm run emulador` (Ctrl+C encerra).
// Com argumentos, sobe, espera, roda o comando e encerra:
//   node firebase/emulador.mjs npx vitest run ...
// As portas ficam só em 127.0.0.1, e nada é gravado entre uma execução e outra.
import { spawn, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pasta = dirname(fileURLToPath(import.meta.url));
const raiz = dirname(pasta);
const IMAGEM = "aura-emulador";
const comando = process.argv.slice(2);

function docker(args, opcoes = {}) {
  return spawnSync("docker", args, { stdio: "inherit", ...opcoes });
}

const versao = docker(["info"], { stdio: "ignore" });
if (versao.error || versao.status !== 0) {
  console.error("O Docker não respondeu. Abra o Docker Desktop e tente de novo.");
  process.exit(1);
}
if (docker(["build", "--quiet", "--tag", IMAGEM, pasta]).status !== 0) process.exit(1);

// Só o contêiner deste script, se uma execução anterior o deixou para trás.
docker(["rm", "--force", IMAGEM], { stdio: "ignore" });
const emulador = spawn(
  "docker",
  [
    "run",
    "--rm",
    "--name",
    IMAGEM,
    "--publish",
    "127.0.0.1:8080:8080",
    "--publish",
    "127.0.0.1:9099:9099",
    "--mount",
    `type=bind,source=${join(raiz, "firebase.json")},target=/aura/firebase.json,readonly`,
    "--mount",
    `type=bind,source=${pasta},target=/aura/firebase,readonly`,
    IMAGEM,
  ],
  { stdio: comando.length > 0 ? "ignore" : "inherit" },
);

function encerrar(codigo) {
  docker(["rm", "--force", IMAGEM], { stdio: "ignore" });
  process.exit(codigo);
}
process.on("SIGINT", () => encerrar(0));
process.on("SIGTERM", () => encerrar(0));
emulador.on("exit", (codigo) => {
  console.error("O simulador encerrou antes da hora.");
  process.exit(codigo ?? 1);
});

if (comando.length > 0) {
  const responde = (porta) =>
    fetch(`http://127.0.0.1:${porta}/`).then(
      () => true,
      () => false,
    );
  let pronto = false;
  for (let i = 0; i < 120 && !pronto; i++) {
    pronto = (await responde(8080)) && (await responde(9099));
    if (!pronto) await new Promise((seguir) => setTimeout(seguir, 500));
  }
  if (!pronto) {
    console.error("O simulador não respondeu em 60 segundos.");
    encerrar(1);
  }
  const [programa, ...args] = comando;
  // `shell` por causa do `npx`, que no Windows é um `.cmd`. O comando vem do
  // package.json, não de fora.
  const { status } = spawnSync(programa, args, { stdio: "inherit", cwd: raiz, shell: true });
  encerrar(status ?? 1);
}
