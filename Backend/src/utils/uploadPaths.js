import path from 'path';
import { fileURLToPath } from 'url';

// Uploads always go to one fixed folder (not configurable from .env or the admin panel):
//   production (default when NODE_ENV is not development/test) -> /var/www/uploads
//   development / test                                         -> <Backend>/uploads
const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const isDevLike = () => ['development', 'test'].includes(String(process.env.NODE_ENV || '').trim().toLowerCase());

export const defaultUploadRoot = () => (isDevLike() ? path.join(BACKEND_ROOT, 'uploads') : '/var/www/uploads');

export const resolveUploadRoot = () => defaultUploadRoot();
