export function siteProgress(layout) {
  switch (layout) {
    case 'landing': return 'Drawing a landing page';
    case 'portfolio': return 'Drawing a portfolio page';
    case 'menu': return 'Drawing a menu page';
    case 'event': return 'Drawing an event page';
    case 'prices': return 'Drawing a pricing page';
    case 'crm': return 'Building the CRM';
    case 'app': return 'Building the app';
    default: return 'Drawing a page';
  }
}
