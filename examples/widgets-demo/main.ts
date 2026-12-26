import '../../src/styles/base.css'
import '../../src/themes/paper.css'
import { Deck } from '../../src/engine/deck'
import { buildWidgetHtml, defaultWidgetConfig } from '../../src/engine/widgets'
import { exportJxgHtmlSnippet, type JxgScene } from '../../src/editor/jxg/schema'

const demoScene: JxgScene = {
  version: 1,
  boundingbox: [-6, 5.2, 6, -5.2],
  axis: true,
  grid: true,
  keepaspectratio: true,
  objects: [
    { id: 'A', type: 'point', name: 'A', x: -3, y: 1, color: '#b5342a', showLabel: true },
    { id: 'B', type: 'point', name: 'B', x: 3, y: 2, color: '#b5342a', showLabel: true },
    { id: 's1', type: 'segment', a: 'A', b: 'B', color: '#2b5fa8', strokeWidth: 2.5 },
    { id: 'pb1', type: 'perpbisector', a: 'A', b: 'B', color: '#a98342', dash: 1, strokeWidth: 2 },
    { id: 'a', type: 'slider', name: 'a', min: -2, max: 2, initial: 0.4, snap: 0.1, x: -5.2, y: -3.8, width: 3.4, color: '#20206e' },
    { id: 'f1', type: 'functiongraph', expr: 'a*x^2 - 1', color: '#2e8540', strokeWidth: 2.5 },
    { id: 't1', type: 'text', x: 1.6, y: -3.8, tex: 'y = ax^2 - 1', color: '#211e1b', fontSize: 19 },
  ],
}

new Deck(document.getElementById('app') as HTMLElement).mount([
  {
    id: 'cover',
    name: '封面',
    transition: 'morph',
    html: `
      <div class="hd" data-k="hd" style="left:56px;top:32px;width:520px"><b>演示</b>　交互小组件与声明式几何</div>
      <div class="hair" data-k="hair" style="left:56px;top:56px;width:1168px"></div>
      <h1 class="cover-title" style="left:56px;top:170px;width:1168px;font-size:64px">课堂交互小组件与<br>解耦 JSXGraph 编辑器</h1>
      <p class="lead" style="left:56px;top:390px;width:1000px">点击揭晓 / 选择题解析 / 小组大比拼 / 翻翻卡 / 声明式可拖动几何图。<br>所有组件默认静止等待点击，点击底部“编辑”即可可视配置。</p>
    `,
  },
  {
    id: 'reveal',
    name: '点击揭晓与标签切换',
    transition: 'crossfade',
    html: `
      <div class="hd" data-k="hd" style="left:56px;top:32px;width:520px"><b>演示</b>　交互小组件</div>
      <div class="hair" data-k="hair" style="left:56px;top:56px;width:1168px"></div>
      <h1 class="h1" style="left:56px;top:76px;width:900px">按不同按钮，呈现对应提示</h1>
      ${buildWidgetHtml('reveal', defaultWidgetConfig('reveal'), { left: 56, top: 162, width: 570, height: 460 })}
      ${buildWidgetHtml('reveal', {
        title: '手风琴步骤',
        mode: 'accordion',
        items: [
          { label: '第一步：设点坐标', content: '设动点 $M(x,y)$，定点 $F_1(-c,0), F_2(c,0)$。' },
          { label: '第二步：列关系式', content: '$\\sqrt{(x+c)^2+y^2}+\\sqrt{(x-c)^2+y^2}=2a$' },
          { label: '第三步：移项平方', content: '消去根号后令 $b^2 = a^2 - c^2$。' },
        ],
      }, { left: 656, top: 162, width: 568, height: 460 })}
    `,
  },
  {
    id: 'quiz',
    name: '选择题与解析',
    transition: 'crossfade',
    html: `
      <div class="hd" data-k="hd" style="left:56px;top:32px;width:520px"><b>演示</b>　交互小组件</div>
      <div class="hair" data-k="hair" style="left:56px;top:56px;width:1168px"></div>
      <h1 class="h1" style="left:56px;top:76px;width:900px">课堂检测：即时判定与解析</h1>
      ${buildWidgetHtml('quiz', defaultWidgetConfig('quiz'), { left: 56, top: 158, width: 570, height: 480 })}
      ${buildWidgetHtml('quiz', {
        title: '多选挑战',
        multiple: true,
        prompt: '下列方程中，表示焦点在 $x$ 轴上的椭圆的有？',
        options: [
          { id: 'A', text: '$\\frac{x^2}{9}+\\frac{y^2}{4}=1$' },
          { id: 'B', text: '$\\frac{x^2}{4}+\\frac{y^2}{9}=1$' },
          { id: 'C', text: '$4x^2+9y^2=36$' },
          { id: 'D', text: '$x^2+y^2=4$' },
        ],
        correctIds: ['A', 'C'],
        explainOk: '全对！A 显然满足 $a^2=9>4=b^2$；C 同除以 $36$ 即为 A。',
        explainBad: '提示：先把方程化为标准形式 $\\frac{x^2}{m}+\\frac{y^2}{n}=1$，看哪个分母更大！',
        showAnswerOnWrong: false,
      }, { left: 656, top: 158, width: 568, height: 480 })}
    `,
  },
  {
    id: 'pk',
    name: '小组大比拼与翻翻卡',
    transition: 'crossfade',
    html: `
      <div class="hd" data-k="hd" style="left:56px;top:32px;width:520px"><b>演示</b>　交互小组件</div>
      <div class="hair" data-k="hair" style="left:56px;top:56px;width:1168px"></div>
      <h1 class="h1" style="left:56px;top:76px;width:900px">课堂 PK 计分板与复习翻翻卡</h1>
      ${buildWidgetHtml('scoreboard', defaultWidgetConfig('scoreboard'), { left: 56, top: 156, width: 700, height: 460 })}
      ${buildWidgetHtml('flip', defaultWidgetConfig('flip'), { left: 784, top: 156, width: 440, height: 460 })}
    `,
  },
  {
    id: 'jxg',
    name: '声明式 JSXGraph 几何图',
    transition: 'crossfade',
    html: `
      <div class="hd" data-k="hd" style="left:56px;top:32px;width:520px"><b>演示</b>　声明式几何场景</div>
      <div class="hair" data-k="hair" style="left:56px;top:56px;width:1168px"></div>
      <h1 class="h1" style="left:56px;top:76px;width:1100px">可拖动自由点、中垂线与滑块抛物线</h1>
      <p class="small" style="left:56px;top:140px;width:1100px">直接拖动红点 A、B 或底部滑块 a；进入“编辑”模式双击图形可打开解耦的 JSXGraph GUI 编辑器继续修改。</p>
      ${exportJxgHtmlSnippet(demoScene, { left: 190, top: 184, width: 900, height: 492 })}
    `,
  },
])
