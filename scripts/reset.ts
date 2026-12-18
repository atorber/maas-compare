import { resetDbFile } from './import-bundle';

/** 删除数据库文件（含 -wal/-shm）并重建空库。随后需运行 npm run db:migrate 与 db:import（或直接 npm run collect）。 */
resetDbFile();
