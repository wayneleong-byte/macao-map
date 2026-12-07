/*
 * palette.js
 * 澳門互動地圖（第一版）—— 指定調色板
 *
 * 這裏集中存放全部顏色，app.js 只從這裏取值，方便日後微調。
 * 所有幾何均來自 OpenFreeMap / OpenMapTiles / OpenStreetMap 矢量瓦片，
 * 本檔不包含、亦不複製任何第三方網站的樣式程式碼。
 */
window.MAP_PALETTE = {
  /* 背景 / 陸地、標籤 */
  land:  '#F2EEE5',   // 稻白米白：陸地與背景
  label: '#1A1A1A',   // 標籤文字

  /* 水體 */
  waterFill:   '#D3ECEA', // 淺青綠：海、河、運河、湖、通用水體填充
  seaStroke:   '#438594', // 海描邊
  waterStroke: '#789A9D', // 河／運河／湖／通用水體描邊

  /* 土地覆蓋與土地利用：fill 填充、stroke 描邊 */
  park:       { fill: '#B8BE9D', stroke: '#909878' }, // 公園
  forest:     { fill: '#929F70', stroke: '#68764C' }, // 森林
  grass:      { fill: '#CDD2B4', stroke: '#A6AD8C' }, // 草地
  beach:      { fill: '#E7D9B2', stroke: '#CBBE95' }, // 海灘
  scrub:      { fill: '#C5C69F', stroke: '#A2A37F' }, // 灌叢
  rock:       { fill: '#B8B2A6', stroke: '#969088' }, // 岩石
  commercial: { fill: '#C9A86B', stroke: '#A8854A' }, // 商業
  industrial: { fill: '#B0ABA2', stroke: '#8E8A82' }, // 工業
  airport:    { fill: '#D8D2C4', stroke: '#9A9488' }, // 機場

  /* 線狀要素 */
  riverline: '#6F969A', // 河線描邊
  coast:     '#438594', // 海岸描邊
  coastglow: '#52B5BE', // 海岸光暈描邊
  railway:   '#45413B', // 鐵路描邊
  ridge:     '#8C8678', // 山脊描邊

  /* 山峰 */
  peak: { fill: '#6E5A3A', stroke: '#3E2E12' },

  /* 道路 */
  road:          '#98938B', // 一般道路描邊
  roadTertiary:  '#79746C', // 三級路
  roadSecondary: '#57534C', // 二級路
  roadPrimary:   '#37332F', // 一級路
  roadMotorway:  '#1F1D1A'  // 高速
};
