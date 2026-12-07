export async function runShellTests() {
  const results = [];
  const check = (name, condition) => {
    results.push({ name, pass: Boolean(condition) });
    if (!condition) throw new Error(name);
  };
  const waitUntil = (predicate, milliseconds = 4000) => new Promise((resolve, reject) => {
    const end = performance.now() + milliseconds;
    function frame() {
      if (predicate()) return resolve();
      if (performance.now() > end) return reject(new Error('畫面狀態等待逾時'));
      requestAnimationFrame(frame);
    }
    frame();
  });
  const get = id => document.getElementById(id);

  get('openHome').click();
  check('首頁顯示時，地圖控制不可被鍵盤選取', !get('home').hidden && get('mapShell').inert);
  check('首頁後方的地圖畫布亦不可被鍵盤選取', getComputedStyle(get('map')).visibility === 'hidden');
  get('skipHome').click();
  check('跳過首頁可直接操作地圖', get('home').hidden && !get('mapShell').inert);
  check('搜尋欄獲得焦點', document.activeElement === get('citySearch'));
  get('openHome').click();
  check('可由地圖返回首頁', !get('home').hidden && document.activeElement === get('enterMap'));
  get('enterMap').click();
  check('主按鈕可開啟地圖', get('home').hidden && !get('mapShell').inert);
  check('項目名稱不帶城市名稱', document.title === '地景工房 TERRAIN ATELIER');

  window.MAP.easeTo({ center: [-58.3816, -34.6037], duration: 0 });
  await waitUntil(() => get('coordinates').textContent.includes('S'));
  check('座標正確區分南緯及西經', get('coordinates').textContent.includes('34.6037° S') && get('coordinates').textContent.includes('58.3816° W'));
  get('reset').click();
  await waitUntil(() => Math.abs(window.MAP.getCenter().lng - 113.5569) < 0.00001);
  check('重置回到科學館而非城市中心', Math.abs(window.MAP.getCenter().lat - 22.1861) < 0.00001);
  check('重置同步地點名稱', get('currentPlace').textContent === '澳門科學館');

  get('legendToggle').click();
  check('圖例開關顯示圖例', !get('legend').hidden);
  get('legendToggle').click();
  check('圖例可關閉', get('legend').hidden);
  check('全頁沒有橫向溢出', document.documentElement.scrollWidth <= window.innerWidth);
  return results;
}
