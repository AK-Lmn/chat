const outputStyle = {
  margin: 0, padding: 12, borderRadius: 12, background: 'var(--color-background-secondary, #8881)',
  overflow: 'auto', maxHeight: 220, fontSize: 12,
};
const failedOutputStyle = {fontFamily: 'monospace', whiteSpace: 'pre-wrap'};

export function TurnOutputs({outputs}) {
  const visible = outputs.filter(({text}) => text?.trim());
  if (!visible.length) return null;
  return (
    <div style={outputStyle}>
      {visible.map(({text, bad}, index) => bad ? (
        <div key={index} role="group" aria-label="Failed output" style={failedOutputStyle}>
          <strong>Failed</strong>{' · '}{text}
        </div>
      ) : (
        <pre key={index} style={{margin: 0}}>{text}</pre>
      ))}
    </div>
  );
}
