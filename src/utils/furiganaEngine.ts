import { gunzipSync } from 'fflate';
import DynamicDictionaries from 'kuromoji/src/dict/DynamicDictionaries';
import Tokenizer, { type IpadicToken } from 'kuromoji/src/Tokenizer';
import type { FuriganaToken, LyricLineData, ReadingSource } from '../types/models';
import {
  buildLineRomaji,
  containsJapaneseKana,
  containsKanji,
  createFuriganaTokens,
  isKanjiChar,
  splitKanjiAndOkurigana,
  toHiragana,
} from './japanese';
import { alignTranslations, parseLrcText } from './lyricParser';

// Simplified-to-Japanese-Shinjitai character map so user-uploaded QQ Music Japanese lyrics
// that accidentally contain Simplified Chinese characters still get accurate furigana via Kuromoji!
const SIMPLIFIED_TO_SHINJITAI: Record<string, string> = {
  风: '風', 爱: '愛', 梦: '夢', 泪: '涙', 樱: '桜', 时: '時', 间: '間',
  见: '見', 语: '語', 绘: '絵', 续: '続', 远: '遠', 东: '東', 车: '車',
  鸟: '鳥', 云: '雲', 叶: '葉', 华: '華', 气: '気', 乐: '楽', 颜: '顔',
  愿: '願', 头: '頭', 门: '門', 问: '問', 闻: '聞', 开: '開', 闭: '閉',
  飞: '飛', 无: '無', 现: '現', 实: '実', 终: '終', 结: '結', 绝: '絶',
  给: '給', 统: '統', 绿: '緑', 红: '紅', 约: '約', 线: '線', 细: '細',
  织: '織', 经: '経', 绑: '縛', 鸣: '鳴', 银: '銀', 镜: '鏡', 长: '長',
  闪: '閃', 阳: '陽', 阴: '陰', 难: '難', 响: '響', 页: '頁', 顷: '頃',
  顺: '順', 须: '須', 顿: '頓', 颗: '顆', 题: '題', 饮: '飲', 馆: '館',
  马: '馬', 驱: '駆', 验: '験', 骑: '騎', 鱼: '魚', 鲜: '鮮', 黑: '黒',
  默: '黙', 齐: '斉', 齿: '歯', 龙: '龍', 龟: '亀', 传: '伝', 伤: '傷',
  伪: '偽', 侧: '側', 倾: '傾', 假: '仮', 偿: '償', 儿: '児', 兰: '蘭',
  关: '関', 兴: '興', 养: '養', 冈: '岡', 册: '冊', 军: '軍', 农: '農',
  冲: '衝', 决: '決', 况: '況', 冻: '凍', 凉: '涼', 减: '減', 几: '幾',
  凤: '鳳', 击: '撃', 则: '則', 刚: '剛', 创: '創', 别: '別', 剑: '剣',
  剧: '劇', 劝: '勧', 务: '務', 动: '動', 劲: '勁', 劳: '労', 势: '勢',
  勋: '勲', 升: '昇', 协: '協', 单: '単', 卖: '売', 卫: '衛', 卷: '巻',
  历: '歴', 压: '圧', 厌: '厭', 县: '県', 发: '発', 变: '変', 叠: '畳',
  叹: '嘆', 后: '後', 听: '聴', 启: '啓', 吴: '呉', 员: '員', 呜: '嗚',
  咒: '呪', 哑: '唖', 哗: '嘩', 唤: '喚', 啮: '噛', 啸: '嘯', 喷: '噴',
  嘘: '嘘', 团: '団', 园: '園', 围: '囲', 国: '国', 图: '図', 圆: '円',
  圣: '聖', 场: '場', 坏: '壊', 坚: '堅', 坛: '壇', 坝: '壩', 坞: '塢',
  坟: '墳', 坠: '墜', 垄: '壟', 垒: '塁', 垦: '墾', 垫: '墊', 堕: '堕',
  堡: '堡', 境: '境', 墙: '壁', 壮: '壮', 壶: '壺', 处: '処', 备: '備',
  复: '復', 夏: '夏', 夕: '夕', 够: '夠', 夺: '奪', 奇: '奇',
  奋: '奮', 奖: '賞', 奥: '奥', 妆: '粧', 妇: '婦', 妈: '媽', 姗: '姍',
  姜: '姜', 娇: '嬌', 娱: '娯', 婴: '嬰', 婶: '嬸', 学: '学', 孪: '孿',
  宝: '宝', 宠: '寵', 审: '審', 宪: '憲', 宫: '宮', 宽: '寛', 宾: '賓',
  寝: '寝', 对: '対', 寻: '尋', 导: '導', 寿: '寿', 将: '将', 尊: '尊',
  小: '小', 少: '少', 尔: '爾', 尘: '塵', 尚: '尚', 尝: '嘗', 尤: '尤',
  尧: '堯', 尽: '尽', 层: '層', 届: '届', 属: '属', 岁: '歳', 岛: '島',
  岭: '嶺', 崭: '嶄', 巢: '巣', 币: '幣', 帅: '帥', 师: '師', 帐: '帳',
  帘: '簾', 帜: '幟', 带: '帯', 帧: '幀', 帮: '幇', 广: '広', 庄: '荘',
  庆: '慶', 库: '庫', 应: '応', 庙: '廟', 废: '廃', 异: '異', 弃: '棄',
  张: '張', 弯: '湾', 弹: '弾', 强: '強', 归: '帰', 录: '録', 彻: '徹',
  从: '従', 德: '徳', 忆: '憶', 忧: '憂', 怀: '懐', 态: '態', 怜: '憐',
  总: '総', 耻: '恥', 恳: '懇', 恶: '悪', 恼: '悩', 悬: '懸', 悯: '憫',
  惊: '驚', 惠: '恵', 惧: '懼', 惨: '惨', 惩: '懲', 惯: '慣', 愤: '憤',
  慑: '懾', 虑: '慮', 懒: '懶', 戏: '戯', 战: '戦', 户: '戸', 拥: '擁',
  择: '択', 挂: '掛', 挚: '摯', 挡: '擋', 损: '損', 换: '換', 据: '拠',
  扫: '掃', 掷: '擲', 搅: '攪', 摄: '摂', 摆: '擺', 摇: '揺', 摊: '攤',
  扑: '撲', 敌: '敵', 斋: '斎', 斩: '斬', 断: '断', 旧: '旧', 旷: '曠',
  昙: '曇', 显: '顕', 晓: '暁', 晕: '暈', 晖: '暉', 晚: '晩', 暂: '暫',
  暧: '曖', 书: '書', 曾: '曽', 术: '術', 杀: '殺', 杂: '雑', 权: '権',
  极: '極', 构: '構', 枪: '銃', 枫: '楓', 树: '樹', 栖: '棲', 样: '様',
  桥: '橋', 检: '検', 槛: '檻', 机: '機', 欢: '歓', 步: '歩', 残: '残',
  毁: '毀', 毕: '畢', 汇: '匯', 汉: '漢', 污: '汚', 汤: '湯', 沉: '沈',
  沟: '溝', 没: '没', 沥: '瀝', 沦: '淪', 沧: '滄', 泻: '瀉',
  泼: '潑', 泽: '沢', 洁: '潔', 浅: '浅', 浆: '漿', 浇: '澆', 浊: '濁',
  测: '測', 济: '済', 浑: '渾', 浓: '濃', 涂: '塗', 涌: '湧', 润: '潤',
  涨: '漲', 涩: '渋', 渊: '淵', 渐: '漸', 渔: '漁', 温: '温', 游: '遊',
  湾: '湾', 湿: '湿', 溃: '潰', 满: '満', 滤: '濾', 滥: '濫', 滨: '浜',
  滩: '灘', 潜: '潜', 濑: '瀬', 濒: '瀕', 灯: '灯', 灵: '霊', 灾: '災',
  灿: '燦', 炉: '炉', 点: '点', 炼: '煉', 炽: '熾', 烁: '爍', 烂: '爛',
  烛: '燭', 烟: '煙', 烦: '煩', 烧: '焼', 热: '熱', 焕: '煥', 焰: '焔',
  熏: '燻', 爷: '爺', 牵: '牽', 牺: '犠', 状: '状', 犹: '猶', 独: '独',
  狭: '狭', 狮: '獅', 狱: '獄', 猎: '猟', 献: '献', 环: '環', 电: '電',
  画: '画', 畅: '暢', 疗: '療', 疮: '瘡', 疯: '瘋', 痉: '痙', 瘫: '癱',
  痴: '痴', 瘾: '癮', 癣: '癬', 皱: '皺', 盐: '塩', 监: '監', 盖: '蓋',
  盗: '盗', 盘: '盤', 众: '衆', 睁: '睜', 瞒: '瞞', 瞩: '矚', 矫: '矯',
  矶: '磯', 矿: '鉱', 码: '碼', 础: '礎', 硕: '碩', 确: '確', 礼: '礼',
  祷: '祷', 祸: '禍', 禅: '禅', 离: '離', 种: '種', 积: '積', 称: '称',
  秽: '穢', 稳: '穏', 稻: '稲', 穗: '穂', 穷: '窮', 窃: '窃', 窍: '竅',
  窜: '竄', 窝: '窩', 窥: '窺', 竖: '竪', 竞: '競', 笔: '筆', 笼: '籠',
  筑: '築', 筛: '篩', 筝: '箏', 筹: '籌', 签: '簽', 简: '簡', 节: '節',
  范: '範', 篮: '籃', 篱: '籬', 粮: '糧', 紧: '緊', 纠: '糾', 纤: '繊',
  级: '級', 纪: '紀', 纬: '緯', 纯: '純', 纱: '紗', 纲: '綱', 纳: '納',
  纵: '縦', 纶: '綸', 纷: '紛', 纸: '紙', 纹: '紋', 纺: '紡', 纽: '紐',
  练: '練', 组: '組', 绅: '紳', 绊: '絆', 绍: '紹', 绎: '繹', 绒: '絨',
  绕: '繞', 绚: '絢', 络: '絡', 绞: '絞', 绢: '絹', 绣: '繍', 继: '継',
  绩: '績', 绪: '緒', 绫: '綾', 绮: '綺', 绯: '緋', 绳: '縄', 维: '維',
  绵: '綿', 绸: '綢', 综: '綜', 绽: '綻', 缀: '綴', 缅: '緬', 缆: '纜',
  缓: '緩', 缔: '締', 缕: '縷', 编: '編', 缘: '縁', 缚: '縛', 缝: '縫',
  缠: '纏', 缤: '繽', 缩: '縮', 缭: '繚', 缮: '繕', 缴: '繳', 罗: '羅',
  罚: '罰', 罢: '罷', 羁: '羈', 羡: '羨', 义: '義', 习: '習', 联: '連',
  聪: '聡', 耸: '聳', 职: '職', 肃: '粛', 肠: '腸', 肤: '膚', 肾: '腎',
  肿: '腫', 胀: '脹', 胁: '脅', 胜: '勝', 胶: '膠', 脉: '脈', 脏: '臓',
  脑: '脳', 脓: '膿', 脱: '脱', 脸: '顔', 腊: '臘', 腻: '膩', 腾: '騰',
  舆: '輿', 舍: '舎', 舰: '艦', 舱: '艙', 艰: '艱', 艳: '艶', 艺: '芸',
  芜: '蕪', 苇: '葦', 苍: '蒼', 苏: '蘇', 茎: '茎', 茧: '繭', 荆: '荊',
  荐: '薦', 荡: '蕩', 荣: '栄', 荧: '蛍', 荫: '蔭', 药: '薬', 莓: '苺',
  莲: '蓮', 获: '獲', 莹: '瑩', 莺: '鶯', 萝: '蘿', 萤: '蛍', 营: '営',
  萧: '蕭', 萨: '薩', 蓝: '藍', 蔷: '薔', 蕴: '蘊', 薰: '薫', 虏: '虜',
  虚: '虚', 虽: '雖', 虾: '蝦', 蚀: '蝕', 蚁: '蟻', 蚕: '蚕', 蛮: '蛮',
  蜕: '蛻', 蜗: '蝸', 蜡: '蝋', 蝇: '蝿', 蝉: '蝉', 补: '補',
  衬: '襯', 袄: '襖', 袜: '襪', 袭: '襲', 装: '装', 里: '裏', 裤: '褲',
  观: '観', 规: '規', 觅: '覓', 视: '視', 览: '覧', 觉: '覚', 触: '触',
  订: '訂', 计: '計', 讯: '訊', 讨: '討', 让: '譲', 训: '訓', 议: '議',
  记: '記', 讲: '講', 讳: '諱', 讶: '訝', 许: '許', 论: '論', 讼: '訟',
  讽: '諷', 设: '設', 访: '訪', 诀: '訣', 证: '証', 评: '評', 诅: '詛',
  识: '識', 诈: '詐', 诉: '訴', 诊: '診', 词: '詞', 诏: '詔', 译: '訳',
  试: '試', 诗: '詩', 诚: '誠', 诛: '誅', 话: '話', 诞: '誕', 诠: '詮',
  诡: '詭', 询: '詢', 诣: '詣', 该: '該', 详: '詳', 诫: '誡', 诬: '誣',
  误: '誤', 诱: '誘', 诲: '誨', 说: '説', 诵: '誦', 请: '請', 诸: '諸',
  诺: '諾', 读: '読', 诽: '誹', 课: '課', 谁: '誰', 调: '調', 谅: '諒',
  谈: '談', 谊: '誼', 谋: '謀', 谍: '諜', 谎: '謊', 谐: '諧', 谒: '謁',
  谓: '謂', 谚: '諺', 谜: '謎', 谢: '謝', 谣: '謡', 谤: '謗', 谦: '謙',
  谨: '謹', 谬: '謬', 谱: '譜', 谴: '譴', 贝: '貝', 贞: '貞', 负: '負',
  财: '財', 贡: '貢', 贫: '貧', 货: '貨', 贩: '販', 贪: '貪', 贯: '貫',
  责: '責', 贮: '貯', 贴: '貼', 贵: '貴', 贷: '貸', 贸: '貿', 费: '費',
  贺: '賀', 贼: '賊', 贿: '賄', 赁: '賃', 赂: '賂', 赃: '贓', 资: '資',
  赈: '賑', 赋: '賦', 赌: '賭', 赎: '贖', 赏: '賞', 赐: '賜', 赔: '賠',
  赖: '頼', 赘: '贅', 赚: '賺', 赛: '賽', 赞: '賛', 赠: '贈', 赢: '贏',
  赶: '趕', 趋: '趨', 跃: '躍', 践: '践', 踊: '踊', 踌: '躊', 踪: '蹤',
  躯: '躯', 轧: '軋', 轨: '軌', 轩: '軒', 转: '転', 轮: '輪', 软: '軟',
  轰: '轟', 轴: '軸', 轻: '軽', 载: '載', 轿: '轎', 较: '較', 辅: '輔',
  辆: '輛', 辈: '輩', 辉: '輝', 辐: '輻', 辑: '輯', 输: '輸', 辖: '轄',
  辙: '轍', 辞: '辞', 辩: '弁', 边: '辺', 辽: '遼', 达: '達', 迁: '遷',
  过: '過', 迈: '邁', 运: '運', 还: '還', 这: '這', 进: '進', 违: '違',
  连: '連', 迟: '遅', 迹: '跡', 适: '適', 选: '選', 逊: '遜', 递: '逓',
  逻: '邏', 遗: '遺', 遥: '遥', 邮: '郵', 邻: '隣', 郁: '鬱', 酝: '醞',
  酱: '醤', 酿: '醸', 释: '釈', 鉴: '鑑', 针: '針', 钉: '釘', 钓: '釣',
  钗: '釵', 钝: '鈍', 钞: '鈔', 钟: '鐘', 钢: '鋼', 钥: '鑰', 钦: '欽',
  钧: '鈞', 钩: '鈎', 钮: '鈕', 钱: '銭', 钳: '鉗', 钵: '鉢', 钻: '鑽',
  铁: '鉄', 铃: '鈴', 铅: '鉛', 铜: '銅', 铝: '鋁', 铠: '鎧', 铭: '銘',
  铰: '鉸', 铲: '鏟', 铳: '銃', 铸: '鋳', 铺: '舗', 链: '鎖', 销: '銷',
  锁: '鎖', 锄: '鋤', 锅: '鍋', 锈: '錆', 锋: '鋒', 锐: '鋭', 错: '錯',
  锚: '錨', 锡: '錫', 锣: '鑼', 锤: '錘', 锥: '錐', 锦: '錦', 锭: '錠',
  键: '鍵', 锯: '鋸', 锻: '鍛', 镀: '鍍', 镇: '鎮', 镊: '鑷', 镐: '鎬',
  镖: '鏢', 镯: '鐲', 镰: '鎌', 镶: '鑲', 闩: '閂', 闯: '闖', 闰: '閏',
  闲: '閑', 闷: '悶', 闸: '閘', 闹: '鬧', 闺: '閨', 闽: '閩', 阀: '閥',
  阁: '閣', 阅: '閲', 阈: '閾', 阉: '閹', 阎: '閻', 阐: '闡', 阑: '闌',
  阔: '闊', 阖: '闔', 阙: '闕', 队: '隊', 阵: '陣', 阶: '階', 际: '際',
  陆: '陸', 陈: '陳', 陕: '陝', 陨: '隕', 险: '険', 随: '随', 隐: '隠',
  隶: '隷', 雏: '雛', 雳: '靂', 雾: '霧', 霉: '黴', 静: '静', 韦: '韋',
  韧: '靱', 韩: '韓', 韬: '韜', 韵: '韻', 顶: '頂', 项: '項', 顽: '頑',
  顾: '顧', 颁: '頒', 颂: '頌', 预: '預', 颅: '顱', 领: '領', 颇: '頗',
  颈: '頸', 颊: '頬', 频: '頻', 颓: '頽', 颖: '穎', 颚: '顎', 额: '額',
  颠: '顛', 颤: '顫', 飘: '飄', 飙: '飆', 饥: '飢', 饭: '飯', 饯: '餞',
  饰: '飾', 饱: '飽', 饲: '飼', 饴: '飴', 饵: '餌', 饶: '饒', 饺: '餃',
  饼: '餅', 饿: '餓', 馁: '餒', 馅: '餡', 馈: '饋', 馋: '饞', 馏: '餾',
  馒: '饅', 驭: '馭', 驮: '駄', 驯: '馴', 驰: '馳', 驳: '駁', 驴: '驢',
  驶: '駛', 驹: '駒', 驻: '駐', 驼: '駝', 驾: '駕', 驿: '駅', 骁: '驍',
  骂: '罵', 骄: '驕', 骆: '駱', 骇: '駭', 骋: '騁', 骏: '駿', 骗: '騙',
  骚: '騒', 骤: '驟', 鲁: '魯', 鲇: '鮎', 鲈: '鱸', 鲋: '鮒', 鲍: '鮑',
  鲑: '鮭', 鲔: '鮪', 鲛: '鮫', 鲤: '鯉', 鲨: '鯊', 鲫: '鯽', 鲭: '鯖',
  鲲: '鯤', 鲸: '鯨', 鳃: '鰓', 鳄: '鰐', 鳍: '鰭', 鳌: '鰲', 鳕: '鱈',
  鳖: '鼈', 鳗: '鰻', 鳞: '鱗', 鸠: '鳩', 鸡: '鶏', 鸢: '鳶', 鸥: '鴎',
  鸦: '鴉', 鸭: '鴨', 鸮: '梟', 鸯: '鴦', 鸳: '鴛', 鸵: '鴕', 鸽: '鳩',
  鸾: '鸞', 鸿: '鴻', 鹃: '鵑', 鹅: '鵝', 鹈: '鵜', 鹉: '鵡', 鹊: '鵲',
  鹌: '鶉', 鹏: '鵬', 鹤: '鶴', 鹦: '鸚', 鹫: '鷲', 鹭: '鷺', 鹰: '鷹',
  鹳: '鸛', 麦: '麦', 黄: '黄', 龄: '齢',
};

export function normalizeToShinjitai(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    out += SIMPLIFIED_TO_SHINJITAI[ch] ?? ch;
  }
  return out;
}

export type DictFileReader = (filename: string) => Promise<Uint8Array>;

let tokenizerPromise: Promise<Tokenizer> | null = null;
let tokenizerReady = false;

export function isFuriganaEngineReady(): boolean {
  return tokenizerReady;
}

async function defaultBrowserDictReader(filename: string): Promise<Uint8Array> {
  // Load .dat.bin from public/dict/ so Android WebViewAssetLoader doesn't tamper with .gz
  const binName = filename.replace(/\.dat\.gz$/, '.dat.bin');
  const baseUrl =
    typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : '/';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const resp = await fetch(`${normalizedBase}dict/${binName}`);
  if (!resp.ok) {
    throw new Error(`Failed to load Japanese dictionary file ${binName}: HTTP ${resp.status}`);
  }
  const ab = await resp.arrayBuffer();
  return new Uint8Array(ab);
}

function decompressIfGzipped(rawBytes: Uint8Array): ArrayBuffer {
  let u8 = rawBytes;
  if (u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b) {
    u8 = gunzipSync(u8);
  }
  // Ensure clean 0-offset exact ArrayBuffer for TypedArray constructors (Int32Array / Int16Array / Uint32Array)
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
}

export function initFuriganaEngine(customReader?: DictFileReader): Promise<Tokenizer> {
  if (tokenizerPromise && !customReader) {
    return tokenizerPromise;
  }

  const reader = customReader ?? defaultBrowserDictReader;
  const files = [
    'base.dat.gz',
    'check.dat.gz',
    'tid.dat.gz',
    'tid_pos.dat.gz',
    'tid_map.dat.gz',
    'cc.dat.gz',
    'unk.dat.gz',
    'unk_pos.dat.gz',
    'unk_map.dat.gz',
    'unk_char.dat.gz',
    'unk_compat.dat.gz',
    'unk_invoke.dat.gz',
  ] as const;

  const p = Promise.all(
    files.map(async (f) => {
      const raw = await reader(f);
      return decompressIfGzipped(raw);
    })
  ).then((buffers) => {
    const dic = new DynamicDictionaries();
    dic.loadTrie(new Int32Array(buffers[0]), new Int32Array(buffers[1]));
    dic.loadTokenInfoDictionaries(
      new Uint8Array(buffers[2]),
      new Uint8Array(buffers[3]),
      new Uint8Array(buffers[4])
    );
    dic.loadConnectionCosts(new Int16Array(buffers[5]));
    dic.loadUnknownDictionaries(
      new Uint8Array(buffers[6]),
      new Uint8Array(buffers[7]),
      new Uint8Array(buffers[8]),
      new Uint8Array(buffers[9]),
      new Uint32Array(buffers[10]),
      new Uint8Array(buffers[11])
    );
    tokenizerReady = true;
    return new Tokenizer(dic);
  });

  if (!customReader) {
    tokenizerPromise = p;
  }
  return p;
}

/**
 * Annotate a plain text line using Kuromoji offline morphological analyzer.
 * Every Kanji character gets a Hiragana reading (with Simplified->Shinjitai fallback if needed).
 */
export function annotateTextWithKuromoji(
  tokenizer: Tokenizer,
  text: string
): { surface: string; reading?: string; isKanji: boolean; source: ReadingSource }[] {
  if (!text) return [];
  if (!containsKanji(text)) {
    return [{ surface: text, isKanji: false, source: 'none' }];
  }

  // Normalize same-length simplified chars for lookup while slicing original `text` for surface!
  let normText = '';
  const sameLengthNorm = (() => {
    for (let i = 0; i < text.length; i++) {
      const mapped = SIMPLIFIED_TO_SHINJITAI[text[i]] ?? text[i];
      if (mapped.length !== 1) return false;
      normText += mapped;
    }
    return true;
  })();

  const queryText = sameLengthNorm ? normText : normalizeToShinjitai(text);
  const tokens: IpadicToken[] = tokenizer.tokenize(queryText);

  const segments: { surface: string; reading?: string; isKanji: boolean; source: ReadingSource }[] =
    [];
  let cursor = 0;

  for (const tk of tokens) {
    const len = tk.surface_form.length;
    const origSurface = sameLengthNorm ? text.slice(cursor, cursor + len) : tk.surface_form;
    cursor += len;

    if (!containsKanji(origSurface)) {
      const last = segments[segments.length - 1];
      if (last && !last.isKanji) {
        last.surface += origSurface;
      } else {
        segments.push({ surface: origSurface, isKanji: false, source: 'none' });
      }
      continue;
    }

    let hiraReading =
      tk.reading && tk.reading !== '*' ? toHiragana(tk.reading) : undefined;

    // Single-char fallback if compound wasn't in IPADIC (e.g. rare proper noun or Chinese credit)
    if (!hiraReading && origSurface.length > 1) {
      let allResolved = true;
      let combined = '';
      for (const ch of origSurface) {
        if (!isKanjiChar(ch)) {
          combined += toHiragana(ch);
          continue;
        }
        const subChar = SIMPLIFIED_TO_SHINJITAI[ch] ?? ch;
        const subTokens = tokenizer.tokenize(subChar);
        const r = subTokens[0]?.reading;
        if (r && r !== '*') {
          combined += toHiragana(r);
        } else {
          allResolved = false;
          break;
        }
      }
      if (allResolved && combined) {
        hiraReading = combined;
      }
    }

    const split = splitKanjiAndOkurigana(origSurface, hiraReading);
    for (const part of split) {
      if (!part.isKanji) {
        const last = segments[segments.length - 1];
        if (last && !last.isKanji) {
          last.surface += part.surface;
        } else {
          segments.push({ surface: part.surface, isKanji: false, source: 'none' });
        }
      } else {
        segments.push({
          surface: part.surface,
          reading: part.reading,
          isKanji: true,
          source: part.reading ? 'kuromoji' : 'none',
        });
      }
    }
  }

  return segments;
}

const QQ_CJK_STD_RE = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/;
const QQ_CJK_WITH_ITER_RE = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u3005]/;

function countCharsMatching(lines: { text: string }[], re: RegExp): number {
  let count = 0;
  for (const l of lines) {
    for (const ch of l.text) {
      if (re.test(ch)) count++;
    }
  }
  return count;
}

/**
 * Full dual-engine lyric processor:
 * 1. Uses QQ Music's official `[kana:...]` sung furigana tag whenever aligned (preserving exact sung ateji like 永遠 -> とわ!).
 * 2. Uses built-in offline Kuromoji dictionary engine for any song without `[kana:...]` AND to fill in any unannotated kanji on Japanese lines (or iteration marks like 日々 -> ひび).
 * 3. Applies user's persistent `customReadings` overrides and builds full-line Hepburn Romaji + aligned Chinese translations.
 */
export async function buildAnnotatedLyrics(
  rawLyric: string,
  rawTrans: string,
  customReadings: Record<string, string> = {},
  customReader?: DictFileReader
): Promise<{ hasOfficialKana: boolean; lines: LyricLineData[] }> {
  const tokenizer = await initFuriganaEngine(customReader);
  const parsed = parseLrcText(rawLyric);
  const translations = alignTranslations(parsed.lines, rawTrans);

  const totalKanaSlots = parsed.kanaEntries.reduce((acc, e) => acc + e.count, 0);
  let activeQQRgx: RegExp | null = null;

  if (totalKanaSlots > 0) {
    const stdCount = countCharsMatching(parsed.lines, QQ_CJK_STD_RE);
    const iterCount = countCharsMatching(parsed.lines, QQ_CJK_WITH_ITER_RE);
    if (stdCount === totalKanaSlots) {
      activeQQRgx = QQ_CJK_STD_RE;
    } else if (iterCount === totalKanaSlots) {
      activeQQRgx = QQ_CJK_WITH_ITER_RE;
    }
  }

  let entryIdx = 0;
  const resultLines: LyricLineData[] = [];

  for (let lineIdx = 0; lineIdx < parsed.lines.length; lineIdx++) {
    const rawLine = parsed.lines[lineIdx];
    const text = rawLine.text;

    if (!text) continue;

    let rawSegments: {
      surface: string;
      reading?: string;
      isKanji: boolean;
      source: ReadingSource;
    }[] = [];

    if (activeQQRgx) {
      let i = 0;
      while (i < text.length) {
        const ch = text[i];
        if (activeQQRgx.test(ch) && entryIdx < parsed.kanaEntries.length) {
          const entry = parsed.kanaEntries[entryIdx++];
          // Collect `entry.count` matching CJK chars (usually consecutive)
          let chunk = '';
          let consumedCjk = 0;
          while (i < text.length && consumedCjk < entry.count) {
            if (activeQQRgx.test(text[i])) {
              consumedCjk++;
            }
            chunk += text[i];
            i++;
          }

          // If followed immediately by `々` when activeQQRgx didn't include `々`, merge and ask Kuromoji!
          if (i < text.length && text[i] === '々') {
            chunk += '々';
            i++;
            const kSegs = annotateTextWithKuromoji(tokenizer, chunk);
            rawSegments.push(...kSegs);
          } else if (entry.reading) {
            rawSegments.push({
              surface: chunk,
              reading: toHiragana(entry.reading),
              isKanji: true,
              source: 'qq-kana',
            });
          } else {
            // Empty reading in [kana:...] (e.g. Chinese title credits or missed kanji).
            // On non-meta lyric lines (or lines containing kana), fill reading via Kuromoji so NO kanji is missed!
            if (!rawLine.isMeta || containsJapaneseKana(chunk)) {
              const kSegs = annotateTextWithKuromoji(tokenizer, chunk);
              rawSegments.push(...kSegs);
            } else {
              rawSegments.push({
                surface: chunk,
                reading: undefined,
                isKanji: true,
                source: 'none',
              });
            }
          }
        } else if (ch === '々') {
          const kSegs = annotateTextWithKuromoji(tokenizer, ch);
          rawSegments.push(...kSegs);
          i++;
        } else {
          const last = rawSegments[rawSegments.length - 1];
          if (last && !last.isKanji) {
            last.surface += ch;
          } else {
            rawSegments.push({ surface: ch, isKanji: false, source: 'none' });
          }
          i++;
        }
      }
    } else {
      rawSegments = annotateTextWithKuromoji(tokenizer, text);
    }

    const index = resultLines.length;
    const tokens = createFuriganaTokens(index, rawSegments, customReadings);
    const romaji = buildLineRomaji(tokens);

    resultLines.push({
      index,
      timeMs: rawLine.timeMs,
      timeTag: rawLine.timeTag,
      rawText: text,
      transText: translations[lineIdx],
      tokens,
      romaji,
      isMeta: rawLine.isMeta,
    });
  }

  return {
    hasOfficialKana: activeQQRgx !== null,
    lines: resultLines,
  };
}

/**
 * Re-apply updated customReadings to existing LyricLineData[] synchronously (0ms, no re-tokenization needed!)
 */
export function reapplyCustomReadings(
  lines: LyricLineData[],
  customReadings: Record<string, string>
): LyricLineData[] {
  return lines.map((line) => {
    const updatedTokens: FuriganaToken[] = line.tokens.map((tk) => {
      if (!tk.isKanji) return tk;
      const custom = customReadings[tk.id] ?? customReadings[`word:${tk.surface}`];
      if (custom !== undefined) {
        return {
          ...tk,
          reading: toHiragana(custom),
          source: 'custom',
        };
      }
      return {
        ...tk,
        reading: tk.defaultReading,
        source: tk.defaultReading ? (tk.source === 'custom' ? 'kuromoji' : tk.source) : 'none',
      };
    });
    return {
      ...line,
      tokens: updatedTokens,
      romaji: buildLineRomaji(updatedTokens),
    };
  });
}
