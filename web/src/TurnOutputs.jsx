const outputStyle = {
  margin: 0, padding: 12, borderRadius: 12, background: 'var(--color-background-secondary, #8881)',
  overflow: 'auto', maxHeight: 220, fontSize: 12,
};
const failedOutputStyle = {...outputStyle, fontFamily: 'monospace', whiteSpace: 'pre-wrap'};

export function TurnOutputs({outputs}) {
  return outputs.map(({text, bad}, index) => {
    if (!text?.trim()) return null;
    if (bad) return (
      <div key={index} role="group" aria-label="Failed output" style={failedOutputStyle}>
        <strong>Failed</strong>{' · '}{text}
      </div>
    );
    return <pre key={index} style={outputStyle}>{text}</pre>;
  });
}
