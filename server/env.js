// Lee el .env de la raíz del proyecto sin importar desde qué carpeta se arranque (IIS arranca desde otra)
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env'), quiet: true });
