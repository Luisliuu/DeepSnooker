// Translate display fields only. Do not walk through checkpoints, shot arrays or layouts.
function displayMessages(result) {
  const labels = /*CATALOG*/{};
  function translate(record) {
    if (!record) return;
    for (const key of ['ending', 'reason', 'miss_reason', 'foul', 'error']) {
      const value = record[key];
      if (typeof value === 'string' && Object.hasOwn(labels, value)) record[key] = labels[value];
    }
  }
  translate(result);
  for (const item of [result?.state, result?.state?.pending, result?.plan, result?.result,
                      result?.table, result?.decision, result?.preview]) translate(item);
  return result;
}
