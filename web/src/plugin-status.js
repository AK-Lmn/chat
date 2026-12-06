export const pluginStatus = (plugin) => {
  if (plugin.status !== 'ready') return 'soon';
  return plugin.id === 'github' || plugin.id === 'linear' ? 'account' : 'ready';
};

export function countPlugins(plugins) {
  const counts = {ready: 0, account: 0, soon: 0};
  for (const plugin of plugins) counts[pluginStatus(plugin)]++;
  return counts;
}
