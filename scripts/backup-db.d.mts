export function backupDir(dbPath: string): string;
export function backupDatabase(dbPath: string, keep?: number): Promise<{ file: string; removed: string[] }>;
export function restoreDatabase(dbPath: string, backupFile: string): { restored: string; previous: string | null };
