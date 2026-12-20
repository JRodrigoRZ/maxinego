type Page<T> = { data: T[] | null; error: unknown; count: number | null };

// El límite del servidor puede ser menor que el tamaño solicitado. Solo se publica
// el resultado completo, aun cuando un error ocurra después de la primera página.
export async function readPages<T extends { id: string }>(
  page: (from: number, to: number) => PromiseLike<Page<T>>,
  consume: (row: T) => void,
) {
  const seen = new Set<string>();
  const pageSize = 500;
  let expected: number | null = null;
  do {
    const { data, count, error } = await page(seen.size, seen.size + pageSize - 1);
    if (error || !Array.isArray(data) || count == null || !Number.isSafeInteger(count) ||
        (expected !== null && expected !== count) || seen.size + data.length > count ||
        (!data.length && seen.size < count)) {
      throw new Error('Consulta incompleta o datos modificados durante la lectura.');
    }
    expected = count;
    for (const row of data) {
      if (!row?.id || seen.has(row.id)) throw new Error('Fila ausente o repetida.');
      seen.add(row.id);
      consume(row);
    }
  } while (seen.size < expected);
}

export async function readAllPages<T extends { id: string }>(
  page: (from: number, to: number) => PromiseLike<Page<T>>
): Promise<T[]> {
  const rows: T[] = [];
  await readPages(page, row => rows.push(row));
  return rows;
}
