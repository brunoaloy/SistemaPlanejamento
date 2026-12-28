export async function submitProgramming(url: string, method: string, payload: Record<string, unknown>) {
  let acknowledgment: string | undefined;
  while (true) {
    const response = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, unavailability_ack: acknowledgment }),
    });
    const data = await response.json();
    if (data.code === 'program_version_conflict') return data;
    if (data.code === 'schedule_unavailability') {
      const details = data.conflicts
        .map((conflict: { team_code?: string; type: string; description: string; observation: string }) =>
          [conflict.team_code, conflict.type, conflict.description, conflict.observation]
            .filter(Boolean)
            .join(' · ')
        )
        .join('\n');
      if (
        !window.confirm(
          `${data.error}\n\n${details}\n\n${data.question || 'Deseja manter a programação mesmo assim?'}`
        )
      )
        return null;
      acknowledgment = data.acknowledgment;
      continue;
    }
    if (!response.ok) throw Error(data.error || 'Erro ao salvar a programação.');
    return data;
  }
}
