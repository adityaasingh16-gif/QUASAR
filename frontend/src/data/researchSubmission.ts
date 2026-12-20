/** Record locally only after the API has accepted an online submission. */
export async function persistResearchSubmission(
  apiMode: boolean, send: () => Promise<unknown>, record: () => void,
) {
  if (apiMode) await send();
  record();
}
