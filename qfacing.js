// qfacing.js — Q 版立绘朝向表 + 镜像计算 + 纹理缓存 + Vec3（地图 qmap.js 和战斗 battle2d*.js 共用）
//
// ART_FACING：AI 出图朝向不统一（一半朝左、一半朝右），表里记录每张原图脸朝哪边（L / R / F）。
// 想让角色脸朝 dir 时 scale.x 的符号由 artScaleX 算；表里没有的按 'R'（与加表之前的行为一致）。
// 新图按文件名登记；测试会比对 Images/qstyle/ 目录（每张 cut.webp 都要在表里）。
//
// loadTex：两边共用一份纹理缓存（同一张立绘在地图和战斗里只加载一次）。
// Vec3：兼容 BABYLON.Vector3 的最小子集（逻辑层用 clone / add / copyFrom / 直接读写 x/y/z）。
(function () {
    'use strict';
    if (typeof PIXI === 'undefined') return;   // loadTex 需要 PIXI.Assets

    const ART_FACING = {
        // 敌人（89 张）
        // 2026-12-19 按原图逐张重看（上一版把「身体朝哪边 / 尾巴甩向哪边」当成了脸朝向，8 张 R 全登记反了）：
        //   敌人立绘实际全部朝左或正面 —— 无 R。F 是左右对称的正面图，拿不准一律 L（3/4 侧脸判 F 会镜像出背面）：
        //   老图 12 张：beikejing juren senlinzhizhu shanxiao shanjing shijing shuiguai shujing yanguai youxia zhongruguai rongyanshilaimu
        //   波1~5 新世界 6 张：jingzhonghanmei jiuyouzhizhu lunhuishouwangzhe shanhujing wanyingzhimu youyingshuimu
        //   波6 星穹/酆都 2 张：bianhuayao（花瓣放射对称）huntianyiyao（铜环放射+中心眼）
        //   其余全部 L（原图朝左，战斗 / 地图往左看时不镜像）
        //   灵宠原图全部朝右 / 正面（仅 spirit_fox-3、ice_butterfly-1 为正面 F），男号 3-5 档原图朝右（朝右看时不镜像）
        'enemy-baihuaxianzi-cut.webp': 'L', 'enemy-beikejing-cut.webp': 'F', 'enemy-bianhuayao-cut.webp': 'F', 'enemy-bibojiao-cut.webp': 'L', 'enemy-bihulongwang-cut.webp': 'L', 'enemy-bingxiong-cut.webp': 'L',
        'enemy-caiyuhuang-cut.webp': 'L', 'enemy-caoyuanjushou-cut.webp': 'L', 'enemy-caoyuanlang-cut.webp': 'L', 'enemy-caoyuanshi-cut.webp': 'L',
        'enemy-caoyuanzhiwang-cut.webp': 'L', 'enemy-danshuijiaoren-cut.webp': 'L', 'enemy-dongxuebianfu-cut.webp': 'L', 'enemy-dongxueyouling-cut.webp': 'L',
        'enemy-fengdugudi-cut.webp': 'L', 'enemy-fengdugujiang-cut.webp': 'L', 'enemy-fengduguizu-cut.webp': 'L', 'enemy-fengdupanguan-cut.webp': 'L',
        'enemy-fenglang-cut.webp': 'L', 'enemy-fengling-cut.webp': 'L', 'enemy-fengmo-cut.webp': 'L', 'enemy-fengshen-cut.webp': 'L', 'enemy-guixushihunshou-cut.webp': 'L', 'enemy-guixuzhizhu-cut.webp': 'L', 'enemy-guiyao-cut.webp': 'L',
        'enemy-lunhuishouwangzhe-cut.webp': 'F',
        'enemy-haiguai-cut.webp': 'L', 'enemy-haimajing-cut.webp': 'L', 'enemy-haiyao-cut.webp': 'L', 'enemy-haiwuyao-cut.webp': 'L',
        'enemy-huabao-cut.webp': 'L', 'enemy-huangquanshiyong-cut.webp': 'L', 'enemy-huangquanyinluren-cut.webp': 'L',
        'enemy-huayao-cut.webp': 'L', 'enemy-huguai-cut.webp': 'L', 'enemy-huofenghuang-cut.webp': 'L', 'enemy-huoling-cut.webp': 'L',
        'enemy-huoshanlingzhu-cut.webp': 'L', 'enemy-huoyanjing-cut.webp': 'L', 'enemy-huntianyiyao-cut.webp': 'F', 'enemy-huxian-cut.webp': 'L', 'enemy-huyao-cut.webp': 'L',
        'enemy-jiaoren-cut.webp': 'L', 'enemy-jiaoshe-cut.webp': 'L', 'enemy-jingzhonghanmei-cut.webp': 'F', 'enemy-jiuyouzhizhu-cut.webp': 'F', 'enemy-juren-cut.webp': 'F', 'enemy-leishou-cut.webp': 'L',
        'enemy-liangtianchiling-cut.webp': 'L', 'enemy-lieshishou-cut.webp': 'L', 'enemy-liyujing-cut.webp': 'L', 'enemy-longwang-cut.webp': 'L', 'enemy-luling-cut.webp': 'L',
        'enemy-luogonglaolong-cut.webp': 'L', 'enemy-luogongshouwei-cut.webp': 'L',
        'enemy-luoyanyao-cut.webp': 'L',
        'enemy-mamianxunshi-cut.webp': 'L', 'enemy-mingbolongyi-cut.webp': 'L', 'enemy-mingbolaolong-cut.webp': 'L', 'enemy-mingbojiaowei-cut.webp': 'L', 'enemy-minghemojiao-cut.webp': 'L', 'enemy-mingzewuhou-cut.webp': 'L', 'enemy-mingzewumei-cut.webp': 'L', 'enemy-muguai-cut.webp': 'L', 'enemy-nijiangguai-cut.webp': 'L', 'enemy-qilin-cut.webp': 'L', 'enemy-qiuyinguai-cut.webp': 'L',
        'enemy-rongyanjushou-cut.webp': 'L', 'enemy-rongyanshilaimu-cut.webp': 'F', 'enemy-senlinshouhu-cut.webp': 'L', 'enemy-senlinzhizhu-cut.webp': 'F',
        'enemy-shabaomo-cut.webp': 'L', 'enemy-shachong-cut.webp': 'L', 'enemy-shamoluxi-cut.webp': 'L', 'enemy-shamozhiwang-cut.webp': 'L',
        'enemy-shanjing-cut.webp': 'F', 'enemy-shanxiao-cut.webp': 'F', 'enemy-shanyao-cut.webp': 'L', 'enemy-shayao-cut.webp': 'L',
        'enemy-shanhujing-cut.webp': 'F',
        'enemy-sheguai-cut.webp': 'L', 'enemy-shendiao-cut.webp': 'L', 'enemy-shijing-cut.webp': 'F', 'enemy-shijuren-cut.webp': 'L',
        'enemy-shuiguai-cut.webp': 'F', 'enemy-shuixian-cut.webp': 'L', 'enemy-shujing-cut.webp': 'F', 'enemy-tengmanguai-cut.webp': 'L',
        'enemy-tianlangzai-cut.webp': 'L', 'enemy-tianshuxingjun-cut.webp': 'L',
        'enemy-tianjiang-cut.webp': 'L', 'enemy-tiannv-cut.webp': 'L', 'enemy-tujiu-cut.webp': 'L', 'enemy-tuyao-cut.webp': 'L',
        'enemy-wangchuannihun-cut.webp': 'L', 'enemy-wangxiangtaizhu-cut.webp': 'L', 'enemy-wanyingzhimu-cut.webp': 'F',
        'enemy-wuyinlongjun-cut.webp': 'L',
        'enemy-xiabing-cut.webp': 'L', 'enemy-xiagujuying-cut.webp': 'L', 'enemy-xiagulingzhu-cut.webp': 'L', 'enemy-xiaguluxi-cut.webp': 'L',
        'enemy-xianhe-cut.webp': 'L', 'enemy-xianren-cut.webp': 'L', 'enemy-xianrenzhangjing-cut.webp': 'L', 'enemy-xiejiang-cut.webp': 'L',
        'enemy-xiejing-cut.webp': 'L', 'enemy-xingaozai-cut.webp': 'L', 'enemy-xingchajingling-cut.webp': 'L', 'enemy-xingguankuilei-cut.webp': 'L', 'enemy-xingjinduwei-cut.webp': 'L', 'enemy-xingjingyouzai-cut.webp': 'L', 'enemy-xingshayao-cut.webp': 'L',
        'enemy-xuelang-cut.webp': 'L', 'enemy-yanguai-cut.webp': 'F', 'enemy-yanshe-cut.webp': 'L',
        'enemy-yaohuwang-cut.webp': 'L', 'enemy-yeniujing-cut.webp': 'L', 'enemy-yinhebuduya-cut.webp': 'L', 'enemy-yinhelongbo-cut.webp': 'L', 'enemy-yingmozai-cut.webp': 'L', 'enemy-yingshijing-cut.webp': 'L', 'enemy-yintaofuren-cut.webp': 'L',
        'enemy-yingwang-cut.webp': 'L', 'enemy-yingyao-cut.webp': 'L', 'enemy-youmingdenghun-cut.webp': 'L', 'enemy-youyingguihuo-cut.webp': 'L', 'enemy-youyingshuimu-cut.webp': 'F', 'enemy-youxia-cut.webp': 'F', 'enemy-yuanshitianzun-cut.webp': 'L',
        'enemy-yuanlinjiao-cut.webp': 'L', 'enemy-yujing-cut.webp': 'L', 'enemy-yunshou-cut.webp': 'L', 'enemy-zhiqiantongzi-cut.webp': 'L', 'enemy-zhizhujing-cut.webp': 'L', 'enemy-zhongruguai-cut.webp': 'F',
        'enemy-zuandiguai-cut.webp': 'L',
        // 副本怪（13 张，2.5 提示词统一朝左）
        'enemy-kuangshiguai-cut.webp': 'L', 'enemy-kuanggongyouling-cut.webp': 'L', 'enemy-huaxianzi-cut.webp': 'L',
        'enemy-qiannianshuyao-cut.webp': 'L', 'enemy-tiejiashou-cut.webp': 'L', 'enemy-kuangshimo-cut.webp': 'L',
        'enemy-rongyanguai-cut.webp': 'L', 'enemy-rongyanjuren-cut.webp': 'L', 'enemy-xinmo-cut.webp': 'L',
        'enemy-huanying-cut.webp': 'L', 'enemy-daozhang-cut.webp': 'L', 'enemy-miwangzhiling-cut.webp': 'L',
        'enemy-xinmohuashen-cut.webp': 'L',
        // 灵宠（15 张，3 进化形态 × 5）：原图全部朝右 / 正面（2026-12-19 复核：之前 2、3 阶多登记成朝左，变身后会背对敌人）
        'pet-fire_crow-1-cut.webp': 'R', 'pet-fire_crow-2-cut.webp': 'R', 'pet-fire_crow-3-cut.webp': 'R',
        'pet-ice_butterfly-1-cut.webp': 'F', 'pet-ice_butterfly-2-cut.webp': 'R', 'pet-ice_butterfly-3-cut.webp': 'R',
        'pet-mystic_turtle-1-cut.webp': 'R', 'pet-mystic_turtle-2-cut.webp': 'R', 'pet-mystic_turtle-3-cut.webp': 'R',
        'pet-spirit_fox-1-cut.webp': 'R', 'pet-spirit_fox-2-cut.webp': 'R', 'pet-spirit_fox-3-cut.webp': 'F',
        'pet-thunder_eagle-1-cut.webp': 'R', 'pet-thunder_eagle-2-cut.webp': 'R', 'pet-thunder_eagle-3-cut.webp': 'R',
        // 玩家（10 张，男 5 档 + 女 5 档）：男号全部朝右（3-5 档之前错登记成 L，高境界男号战斗里背对敌人）；女号正面
        'male-1-cut.webp': 'R', 'male-2-cut.webp': 'R', 'male-3-cut.webp': 'R', 'male-4-cut.webp': 'R', 'male-5-cut.webp': 'R',
        'female-1-cut.webp': 'F', 'female-2-cut.webp': 'F', 'female-3-cut.webp': 'F', 'female-4-cut.webp': 'F', 'female-5-cut.webp': 'F',
        // 玩家姿势立绘（S8-B，40 张 = 10 角色 × run/attack/cast/hit，2026-12-28 逐张过图登记）：
        //   male 20 张全是 3/4 朝右 → R；female run/attack 有方向性（female-3 两张朝左 → L，其余朝右 → R）；
        //   female cast/hit 以正面为主 → F（永不镜像，与 idle 同约定）。战斗里按事件换贴图（battle2d.js 姿势通道），缺图回退 idle
        'male-1-run-cut.webp': 'R', 'male-1-attack-cut.webp': 'R', 'male-1-cast-cut.webp': 'R', 'male-1-hit-cut.webp': 'R',
        'male-2-run-cut.webp': 'R', 'male-2-attack-cut.webp': 'R', 'male-2-cast-cut.webp': 'R', 'male-2-hit-cut.webp': 'R',
        'male-3-run-cut.webp': 'R', 'male-3-attack-cut.webp': 'R', 'male-3-cast-cut.webp': 'R', 'male-3-hit-cut.webp': 'R',
        'male-4-run-cut.webp': 'R', 'male-4-attack-cut.webp': 'R', 'male-4-cast-cut.webp': 'R', 'male-4-hit-cut.webp': 'R',
        'male-5-run-cut.webp': 'R', 'male-5-attack-cut.webp': 'R', 'male-5-cast-cut.webp': 'R', 'male-5-hit-cut.webp': 'R',
        'female-1-run-cut.webp': 'R', 'female-1-attack-cut.webp': 'R', 'female-1-cast-cut.webp': 'F', 'female-1-hit-cut.webp': 'F',
        'female-2-run-cut.webp': 'R', 'female-2-attack-cut.webp': 'R', 'female-2-cast-cut.webp': 'F', 'female-2-hit-cut.webp': 'F',
        'female-3-run-cut.webp': 'L', 'female-3-attack-cut.webp': 'L', 'female-3-cast-cut.webp': 'F', 'female-3-hit-cut.webp': 'F',
        'female-4-run-cut.webp': 'R', 'female-4-attack-cut.webp': 'R', 'female-4-cast-cut.webp': 'F', 'female-4-hit-cut.webp': 'F',
        'female-5-run-cut.webp': 'R', 'female-5-attack-cut.webp': 'R', 'female-5-cast-cut.webp': 'F', 'female-5-hit-cut.webp': 'F'
    };

    // ==================== 立绘朝向 ====================

    // 想让立绘"脸朝 dir"（+1 右 / -1 左）时，scale.x 的符号：原图朝向与目标一致 → +1，相反 → -1（镜像），正面 → 不镜像
    // 读 QFacing.ART_FACING（而不是词法常量）：测试 / 运行时替换表立即生效
    function artFacing(url) { return (QFacing.ART_FACING && QFacing.ART_FACING[url.replace(/^.*\//, '')]) || 'R'; }
    function artScaleX(url, dir) {
        const f = artFacing(url);
        return (f === 'F' || dir === undefined) ? 1 : (f === 'R' ? dir : -dir);
    }

    // ==================== 纹理缓存 ====================
    // 两边共用一份：同一张立绘在地图和战斗里只加载一次
    const texCache = {};
    const texReady = {};        // url → 已到的纹理（peekTex 同步读）
    function loadTex(url) {
        // 失败不缓存（2026-12-24 玩家 report「退出副本后背景变黑一直黑」）：旧实现 catch(() => null) 把失败
        // 结果永久存进 texCache，一次偶发加载失败（弱网 / 404）后这张图永远拿不到——地图背景段就永远黑屏。
        // 改成失败时删掉缓存项，下次 loadTex 重新走 Assets.load（PIXI 内部失败也不缓存，网络恢复即自愈）。
        if (!texCache[url]) texCache[url] = PIXI.Assets.load(url).then(t => { texReady[url] = t; return t; }).catch(() => { delete texCache[url]; return null; });
        return texCache[url];
    }
    // 同步读已到的纹理（S3 技能图标飞行物：动画必须立即开始，不能等异步加载）。没加载 / 没到 / 失败 → null
    function peekTex(url) { return texReady[url] || null; }

    // ==================== 坐标 ====================
    // 兼容 BABYLON.Vector3：逻辑层只用 clone / add / copyFrom / 直接读写 x/y/z。
    // 坐标系沿用 3D 语义：x 横向、z 纵深、y 高度；地图壳里是地图坐标，战斗壳里是画布局部像素。
    function Vec3(x, y, z) { this.x = x || 0; this.y = y || 0; this.z = z || 0; }
    Vec3.prototype.clone = function () { return new Vec3(this.x, this.y, this.z); };
    Vec3.prototype.add = function (v) { return new Vec3(this.x + v.x, this.y + v.y, this.z + v.z); };
    Vec3.prototype.copyFrom = function (v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; };
    Vec3.prototype.set = function (x, y, z) { this.x = x; this.y = y; this.z = z; return this; };

    const QFacing = { ART_FACING, artFacing, artScaleX, loadTex, peekTex, Vec3 };
    window.QFacing = QFacing;
})();
