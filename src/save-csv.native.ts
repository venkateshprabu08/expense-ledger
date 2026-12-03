import { StorageAccessFramework } from 'expo-file-system/legacy';

export async function saveCsv(name: string, contents: string) {
  const folder = await StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!folder.granted) return false;
  const file = await StorageAccessFramework.createFileAsync(folder.directoryUri, name, 'text/csv');
  await StorageAccessFramework.writeAsStringAsync(file, contents);
  return true;
}
