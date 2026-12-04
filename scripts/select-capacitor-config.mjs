import { copyFile } from "node:fs/promises";

const environment = process.argv[2];
const configs = {
  development: "capacitor.config.development.json",
  production: "capacitor.config.production.json",
};

const source = configs[environment];
if (!source) {
  throw new Error(`Entorno Capacitor no válido: ${environment}`);
}

await copyFile(source, "capacitor.config.json");
console.log(`Configuración Capacitor seleccionada: ${environment}`);
