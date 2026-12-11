import { expect, test } from 'bun:test';
import { cleanSite, renderSite } from '../src/sites.js';

test.each(['cinematic', 'editorial'])('localizes Japanese café labels in the %s layout', (look) => {
  const site = cleanSite({
    layout: 'landing',
    look,
    title: 'さくらカフェ',
    about: '静かな街角のカフェです。',
    features: [{ title: 'コーヒー', text: '毎日焙煎しています。' }],
  });
  const html = renderSite(site);
  expect(html).toContain('<html lang="ja">');
  for (const label of ['ご紹介', '詳しく見る', '概要', 'こだわり', 'お問い合わせ', 'メールアドレスを追加']) {
    expect(html).toContain(label);
  }
  for (const label of ['Introducing', 'Learn more', 'What you get', 'Made with care', 'Get in touch', 'Add your email here']) {
    expect(html).not.toContain(label);
  }
  expect(html).toContain('毎日焙煎しています。');
  expect(renderSite({ ...site, title: 'Café', about: 'Open daily', features: [] })).toContain('Get in touch');
});

test('localizes menu controls without translating the menu itself', () => {
  const site = cleanSite({
    layout: 'menu', title: 'さくらカフェ', sections: [{ name: 'お飲み物', items: [{ name: 'コーヒー' }] }],
    hours: ['月曜日 9:00-17:00'],
  });
  const html = renderSite(site, '', 'ja');
  for (const label of ['席を予約する', 'メニューを見る', '営業時間', '住所を追加', '電話番号を追加', 'お飲み物', 'コーヒー']) {
    expect(html).toContain(label);
  }
});
