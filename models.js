// 模型模块 (models.js)
// 包含 Babylon 3D 模型的创建逻辑：玩家 / 敌人纸片人模型与血条，供战斗场景使用
//（探险场景已是 2D 卷轴 qmap.js，血条三件套在探险路径上被 qmap 覆盖）。

// ==================== 玩家模型（纸片人 / Billboard）====================
//
// 玩家不再用几何体拼装，而是用一张带透明通道的立绘贴在始终面向相机的平面上（2.5D 纸片人）。
// 立绘按境界分 5 档选用：Images/portrait/{gender}-{档}.webp（原图在 Images/portrait/raw/，不入库）。
//
// 层级结构（对外接口保持不变）：
//   battle3D.player            TransformNode —— 调用方只操作它的 position / rotation.y，与原积木人完全一致
//   ├─ playerSprite            Plane        —— 贴立绘，每帧对齐相机（不用 BABYLON billboard，否则会覆盖 rotation.y）
//   └─ playerShadow            Disc         —— 地面柔和阴影，让纸片"站"在地上
//
// rotation.y 的语义：atan2(dx, dz)。纸片人不需要真正转向，这里把它的 sin 值转成左右镜像：
//   朝 -X 走 → 立绘水平翻转；朝 +X 走 → 正向。这样玩家左右移动时人物会"转身"。
//
// 任何一步失败（文件缺失、解码失败）都回退到原积木人，保证不会出现空白。

// 纸片人立绘高度（世界单位）。原积木人约 2.2 高（脚 -1.05 到头顶 1.1）。
// 立绘是"整个人"，比怪物几何体略高一点才醒目（默认相机半径 20 时约 90px）
const PLAYER_SPRITE_HEIGHT = 3.2;
// 立绘分档上界（不含）：realm < 2 → 第 1 档，< 4 → 第 2 档 ... 与 qmap.js HERO_TIERS 一致
const PLAYER_SPRITE_TIERS = [2, 4, 6, 8];
// 积木人的头顶高度（相对根节点），血条/灵力条按这个定位；立绘就绪后会被覆盖
const BLOCKY_PLAYER_TOP_Y = 1.1;

EndlessCultivationGame.prototype.createPlayerModel = function() {
    if (!this.battle3D || !this.battle3D.scene) return;
    const scene = this.battle3D.scene;

    // 按性别 + 境界选立绘。立绘只有 5 档（与 qmap.js 的 HERO_TIERS 一致）：
    //   1: 练气/筑基 (0-1)  2: 金丹/元婴 (2-3)  3: 化神/炼虚 (4-5)  4: 合体/大乘 (6-7)  5: 渡劫及以上 (8+)
    // 性别以账号资料 this._user.gender 为准（注册接口存的是 '男'/'女'；player.gender 从未被赋值，不能读）。
    const player = this.persistentState.player;
    const g = this._user && this._user.gender;
    const gender = (g === '女' || g === 'female') ? 'female' : 'male';
    const realm = player.realm?.currentRealm ?? 0;
    let tier = 1;
    for (const bound of PLAYER_SPRITE_TIERS) { if (realm < bound) break; tier++; }
    const spriteUrl = `Images/portrait/${gender}-${tier}.webp`;

    // 根节点：TransformNode 没有渲染体，只承载 position / rotation
    const root = new BABYLON.TransformNode("player", scene);
    root.rotation.y = 0;

    // 立绘平面：先建成透明，纹理加载成功后再显示。
    // 朝向交给 Babylon 的 BILLBOARDMODE_Y（只绕 Y 轴面向相机，保持竖直）。
    const plane = BABYLON.MeshBuilder.CreatePlane("playerSprite", { size: 1 }, scene);
    plane.billboardMode = BABYLON.Mesh.BILLBOARDMODE_Y;
    plane.material = new BABYLON.StandardMaterial("playerSpriteMaterial", scene);
    // 第 4 个参数 invertY 保持默认 true（WebGL 纹理原点在左下角，不翻转会上下颠倒）
    plane.material.diffuseTexture = new BABYLON.Texture(spriteUrl, scene, false, undefined,
        BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
        () => { plane.setEnabled(true); if (this.battle3D) this.battle3D.playerSpriteReady = true; },
        () => { console.warn(`[player] 立绘加载失败，回退到几何体模型: ${spriteUrl}`); this.fallbackToBlockyPlayer(); },
        `Images/portrait/${gender}-${tier}.webp` // 唯一名，避免同名纹理缓存串用
    );
    plane.material.diffuseTexture.hasAlpha = true;
    plane.material.useAlphaFromDiffuseTexture = true;
    plane.material.backFaceCulling = false;        // 镜像（scaling.x<0）时法线翻转，单面会消失
    // 立绘自带光影：关掉光照，用 emissiveColor=白 × 纹理 得到纯纹理色。
    // （disableLighting=true 时 Babylon 只用 emissive 合成，diffuse 不参与——diffuse 白 + emissive 黑会渲染成全黑）
    plane.material.diffuseColor = BABYLON.Color3.Black();
    plane.material.emissiveColor = new BABYLON.Color3(1, 1, 1);
    plane.material.specularColor = BABYLON.Color3.Black();
    plane.material.disableLighting = true;
    plane.material.fogEnabled = true;             // 仍受雾影响，融入场景纵深
    plane.isPickable = false;                     // 拾取交给根节点下方的隐形代理（战斗悬停提示用）
    plane.setEnabled(false);                      // 纹理就绪前不渲染
    plane.parent = root;

    // 等纹理读出真实宽高后再按比例缩放（避免拉伸）
    const fitPlane = () => {
        const tex = plane.material.diffuseTexture;
        const w = tex.getSize?.().width || 0, h = tex.getSize?.().height || 0;
        const aspect = (w && h) ? w / h : 0.56;   // 兜底：常见立绘约 9:16
        plane.metadata = { ...(plane.metadata || {}), aspect };
        plane.scaling.setAll(PLAYER_SPRITE_HEIGHT * aspect, PLAYER_SPRITE_HEIGHT, 1);
        // 原积木人的"原点"在腰部（脚在 -1.05）；这里把脚底对齐到同一个位置，调用方的 y 坐标语义不变
        plane.position.y = PLAYER_SPRITE_HEIGHT / 2 - 1.05;
        // 头顶高度：血条/灵力条按这个定位（createHealthBars 读取）
        if (this.battle3D) this.battle3D.playerTopY = plane.position.y + PLAYER_SPRITE_HEIGHT / 2;
    };
    const tex = plane.material.diffuseTexture;
    if (tex.isReady()) fitPlane();
    else tex.onLoadObservable.add(fitPlane);
    fitPlane(); // 先用兜底比例渲染，纹理就绪后会被覆盖

    // 地面阴影：一个半透明深色圆片，让纸片有"落地"感
    const shadow = BABYLON.MeshBuilder.CreateDisc("playerShadow", { radius: 0.55, tessellation: 24 }, scene);
    shadow.rotation.x = Math.PI / 2;
    shadow.position.y = -1.05 + 0.02;
    const shadowMat = new BABYLON.StandardMaterial("playerShadowMaterial", scene);
    shadowMat.diffuseColor = BABYLON.Color3.Black();
    shadowMat.alpha = 0.35;
    shadowMat.disableLighting = true;
    shadowMat.disableDepthWrite = true;
    shadow.material = shadowMat;
    shadow.isPickable = false;
    shadow.parent = root;

    // 战斗场景的鼠标悬停提示：原实现挂在身体网格的 actionManager 上，这里给一个不可见的拾取代理
    if (this.transientState.battle.inBattle) {
        const proxy = BABYLON.MeshBuilder.CreateBox("playerPickProxy", { width: 1.2, height: 2.4, depth: 0.3 }, scene);
        proxy.visibility = 0;
        proxy.position.y = 0.15;
        proxy.isPickable = true;
        proxy.parent = root;
        proxy.actionManager = new BABYLON.ActionManager(scene);
        proxy.actionManager.registerAction(new BABYLON.ExecuteCodeAction(
            BABYLON.ActionManager.OnPointerOverTrigger,
            () => this.showBattleTooltip('player')
        ));
        proxy.actionManager.registerAction(new BABYLON.ExecuteCodeAction(
            BABYLON.ActionManager.OnPointerOutTrigger,
            () => this.hideBattleTooltip()
        ));
    }

    this.battle3D.player = root;
    this.battle3D.playerSprite = plane;
    this.battle3D.playerSpriteReady = false;
    plane.metadata.facingLeft = false;   // 立绘默认正向（不镜像）

    // 每帧：根据根节点的朝向做左右镜像（朝向相机由 BILLBOARDMODE_Y 负责）。
    // 注意：必须用 add（常驻）而不是在回调里 addOnce 自己——在 observer 回调中再 addOnce，
    // Babylon 会在同一次 notify 里立即执行新 observer，导致同一帧内无限递归、主线程卡死。
    // 镜像用纹理 U 翻转（uScale=-1）而不是 scaling.x=-1：billboard 会把负缩放当成背面，可能再翻一次。
    const alignToCamera = () => {
        if (!this.battle3D || this.battle3D.player !== root || !scene.activeCamera) return;
        if (plane.isDisposed()) { scene.onBeforeRenderObservable.remove(alignToCamera); return; }
        const cam = scene.activeCamera;
        // 把根节点的"前方"向量投影到相机的右方向上：为负说明人物在屏幕上朝左走 → 立绘翻转。
        // （不能用 sin(rotation.y)：沿 Z 轴走时 sin≈0，符号会被浮点误差随机决定）
        const fwdX = Math.sin(root.rotation.y), fwdZ = Math.cos(root.rotation.y);
        const right = cam.getDirection(BABYLON.Axis.X);
        const facingLeft = (fwdX * right.x + fwdZ * right.z) < 0;
        if (facingLeft !== plane.metadata.facingLeft) {
            plane.metadata.facingLeft = facingLeft;
            const tex = plane.material.diffuseTexture;
            tex.uScale = facingLeft ? -1 : 1;
            tex.uOffset = facingLeft ? 1 : 0;
        }
    };
    scene.onBeforeRenderObservable.add(alignToCamera);
    root.metadata = { ...(root.metadata || {}), alignObserver: alignToCamera };
};

// 立绘加载失败时的回退：用原几何体模型替换根节点，并把已设置的坐标搬过去
EndlessCultivationGame.prototype.fallbackToBlockyPlayer = function() {
    if (!this.battle3D || !this.battle3D.scene) return;
    const old = this.battle3D.player;
    const pos = old ? old.position.clone() : null;
    const rot = old ? old.rotation.y : 0;
    if (old) {
        // 先摘掉每帧镜像的 observer，再释放节点
        const observer = old.metadata?.alignObserver;
        if (observer) this.battle3D.scene.onBeforeRenderObservable.remove(observer);
        old.dispose(false, true);
    }
    this.createPlayerModelBlocky();
    if (this.battle3D.player && pos) {
        this.battle3D.player.position.copyFrom(pos);
        this.battle3D.player.rotation.y = rot;
    }
    this.battle3D.playerSprite = null;
    this.battle3D.playerSpriteReady = false;
    this.battle3D.playerTopY = BLOCKY_PLAYER_TOP_Y;
};

// 创建玩家3D模型（几何体拼装版，作为纸片人立绘缺失时的回退）
EndlessCultivationGame.prototype.createPlayerModelBlocky = function() {
    if (!this.battle3D || !this.battle3D.scene) return;

    // 创建玩家身体
    const player = BABYLON.MeshBuilder.CreateCylinder("player", { diameterTop: 0.8, diameterBottom: 1, height: 0.8, tessellation: 8 }, this.battle3D.scene);
    const playerMaterial = new BABYLON.StandardMaterial("playerMaterial", this.battle3D.scene);
    playerMaterial.diffuseColor = new BABYLON.Color3(0.2, 0.5, 0.8);
    playerMaterial.specularColor = new BABYLON.Color3(0.5, 0.5, 0.5);
    playerMaterial.specularPower = 100;
    player.material = playerMaterial;

    // 创建玩家头部
    const playerHead = BABYLON.MeshBuilder.CreateSphere("playerHead", { diameter: 0.6 }, this.battle3D.scene);
    const playerHeadMaterial = new BABYLON.StandardMaterial("playerHeadMaterial", this.battle3D.scene);
    playerHeadMaterial.diffuseColor = new BABYLON.Color3(1, 0.8, 0.7);
    playerHeadMaterial.specularColor = new BABYLON.Color3(0.5, 0.5, 0.5);
    playerHeadMaterial.specularPower = 100;
    playerHead.material = playerHeadMaterial;
    playerHead.position.y = 0.5;
    playerHead.parent = player;

    // 创建玩家头盔
    const helmet = BABYLON.MeshBuilder.CreateCylinder("helmet", { diameterTop: 0.5, diameterBottom: 0.6, height: 0.3, tessellation: 8 }, this.battle3D.scene);
    const helmetMaterial = new BABYLON.StandardMaterial("helmetMaterial", this.battle3D.scene);
    helmetMaterial.diffuseColor = new BABYLON.Color3(0.7, 0.7, 0.7);
    helmetMaterial.specularColor = new BABYLON.Color3(0.9, 0.9, 0.9);
    helmetMaterial.specularPower = 200;
    helmet.material = helmetMaterial;
    helmet.position.y = 0.8;
    helmet.parent = player;

    // 创建玩家眼睛
    const playerEyeMaterial = new BABYLON.StandardMaterial("playerEyeMaterial", this.battle3D.scene);
    playerEyeMaterial.diffuseColor = new BABYLON.Color3(0, 0, 0);

    const leftEye = BABYLON.MeshBuilder.CreateSphere("leftEye", { diameter: 0.1 }, this.battle3D.scene);
    leftEye.material = playerEyeMaterial;
    leftEye.position.x = -0.1;
    leftEye.position.y = 0.6;
    leftEye.position.z = 0.3;
    leftEye.parent = player;

    const rightEye = BABYLON.MeshBuilder.CreateSphere("rightEye", { diameter: 0.1 }, this.battle3D.scene);
    rightEye.material = playerEyeMaterial;
    rightEye.position.x = 0.1;
    rightEye.position.y = 0.6;
    rightEye.position.z = 0.3;
    rightEye.parent = player;

    // 创建玩家嘴巴
    const playerMouth = BABYLON.MeshBuilder.CreateCylinder("playerMouth", { diameter: 0.1, height: 0.02, tessellation: 8 }, this.battle3D.scene);
    const playerMouthMaterial = new BABYLON.StandardMaterial("playerMouthMaterial", this.battle3D.scene);
    playerMouthMaterial.diffuseColor = new BABYLON.Color3(0, 0, 0);
    playerMouth.material = playerMouthMaterial;
    playerMouth.position.y = 0.4;
    playerMouth.position.z = 0.3;
    playerMouth.parent = player;

    // 创建玩家手臂
    const armMaterial = new BABYLON.StandardMaterial("armMaterial", this.battle3D.scene);
    armMaterial.diffuseColor = new BABYLON.Color3(1, 0.8, 0.7);
    armMaterial.specularColor = new BABYLON.Color3(0.5, 0.5, 0.5);
    armMaterial.specularPower = 100;

    // 左臂
    const leftArm = BABYLON.MeshBuilder.CreateCylinder("leftArm", { diameter: 0.2, height: 0.6, tessellation: 6 }, this.battle3D.scene);
    leftArm.material = armMaterial;
    leftArm.position.x = -0.5;
    leftArm.position.y = 0.1;
    leftArm.position.z = 0;
    leftArm.rotation.z = Math.PI / 4;
    leftArm.parent = player;

    // 右臂
    const rightArm = BABYLON.MeshBuilder.CreateCylinder("rightArm", { diameter: 0.2, height: 0.6, tessellation: 6 }, this.battle3D.scene);
    rightArm.material = armMaterial;
    rightArm.position.x = 0.5;
    rightArm.position.y = 0.1;
    rightArm.position.z = 0;
    rightArm.rotation.z = -Math.PI / 4;
    rightArm.parent = player;

    // 创建玩家手
    const handMaterial = new BABYLON.StandardMaterial("handMaterial", this.battle3D.scene);
    handMaterial.diffuseColor = new BABYLON.Color3(1, 0.8, 0.7);
    handMaterial.specularColor = new BABYLON.Color3(0.5, 0.5, 0.5);
    handMaterial.specularPower = 100;

    // 左手 - 调整位置，使其连接到左臂末端
    const leftHand = BABYLON.MeshBuilder.CreateSphere("leftHand", { diameter: 0.15 }, this.battle3D.scene);
    leftHand.material = handMaterial;
    leftHand.position.x = -0.8;
    leftHand.position.y = 0.35;
    leftHand.position.z = 0;
    leftHand.parent = player;

    // 右手 - 调整位置，使其连接到右臂末端
    const rightHand = BABYLON.MeshBuilder.CreateSphere("rightHand", { diameter: 0.15 }, this.battle3D.scene);
    rightHand.material = handMaterial;
    rightHand.position.x = 0.8;
    rightHand.position.y = 0.35;
    rightHand.position.z = 0.;
    rightHand.parent = player;

    // 创建玩家腿部
    const legMaterial = new BABYLON.StandardMaterial("legMaterial", this.battle3D.scene);
    legMaterial.diffuseColor = new BABYLON.Color3(0.2, 0.5, 0.8);
    legMaterial.specularColor = new BABYLON.Color3(0.5, 0.5, 0.5);
    legMaterial.specularPower = 100;

    // 左腿
    const leftLeg = BABYLON.MeshBuilder.CreateCylinder("leftLeg", { diameter: 0.25, height: 0.6, tessellation: 6 }, this.battle3D.scene);
    leftLeg.material = legMaterial;
    leftLeg.position.x = -0.2;
    leftLeg.position.y = -0.7;
    leftLeg.position.z = 0;
    leftLeg.parent = player;

    // 右腿
    const rightLeg = BABYLON.MeshBuilder.CreateCylinder("rightLeg", { diameter: 0.25, height: 0.6, tessellation: 6 }, this.battle3D.scene);
    rightLeg.material = legMaterial;
    rightLeg.position.x = 0.2;
    rightLeg.position.y = -0.7;
    rightLeg.position.z = 0;
    rightLeg.parent = player;

    // 创建玩家脚
    const footMaterial = new BABYLON.StandardMaterial("footMaterial", this.battle3D.scene);
    footMaterial.diffuseColor = new BABYLON.Color3(0.3, 0.3, 0.3);
    footMaterial.specularColor = new BABYLON.Color3(0.5, 0.5, 0.5);
    footMaterial.specularPower = 100;

    // 左脚
    const leftFoot = BABYLON.MeshBuilder.CreateCylinder("leftFoot", { diameter: 0.3, height: 0.1, tessellation: 6 }, this.battle3D.scene);
    leftFoot.material = footMaterial;
    leftFoot.position.x = -0.2;
    leftFoot.position.y = -1.05;
    leftFoot.position.z = 0;
    leftFoot.rotation.x = Math.PI / 2;
    leftFoot.parent = player;

    // 右脚
    const rightFoot = BABYLON.MeshBuilder.CreateCylinder("rightFoot", { diameter: 0.3, height: 0.1, tessellation: 6 }, this.battle3D.scene);
    rightFoot.material = footMaterial;
    rightFoot.position.x = 0.2;
    rightFoot.position.y = -1.05;
    rightFoot.position.z = 0;
    rightFoot.rotation.x = Math.PI / 2;
    rightFoot.parent = player;

    // 存储玩家模型
    this.battle3D.player = player;
    this.battle3D.playerTopY = BLOCKY_PLAYER_TOP_Y;

    // ✅ 添加鼠标悬停提示（仅在战斗场景）
    if (this.transientState.battle.inBattle && this.battle3D.scene && player) {
        console.log('✅ 战斗场景：为玩家添加ActionManager');
        player.actionManager = new BABYLON.ActionManager(this.battle3D.scene);

        // 鼠标进入
        player.actionManager.registerAction(new BABYLON.ExecuteCodeAction(
            BABYLON.ActionManager.OnPointerOverTrigger,
            () => {
                console.log('🖱️ 战斗场景：鼠标移到玩家身上');
                this.showBattleTooltip('player');
            }
        ));

        // 鼠标离开
        player.actionManager.registerAction(new BABYLON.ExecuteCodeAction(
            BABYLON.ActionManager.OnPointerOutTrigger,
            () => {
                console.log('🖱️ 战斗场景：鼠标离开玩家');
                this.hideBattleTooltip();
            }
        ));
    }
};

// 创建敌人3D模型
EndlessCultivationGame.prototype.createEnemyModel = function() {
    if (!this.battle3D || !this.battle3D.scene) return;

    const scene = this.battle3D.scene;
    const enemy = this.transientState.enemy;
    const enemyName = enemy ? String(enemy.name || '') : '';
    const isBoss = enemyName.startsWith('BOSS') || (enemy && enemy.isBoss);
    const isElite = enemyName.startsWith('精英') || (enemy && enemy.isElite);

    // 确定缩放倍率
    const scale = isBoss ? SIZES.ENEMY_SCALE_BOSS : (isElite ? SIZES.ENEMY_SCALE_ELITE : SIZES.ENEMY_SCALE_NORMAL);

    // 识别动物类别
    const category = this.getEnemyCategory ? this.getEnemyCategory(enemyName) : 'HUMANOID';

    // 根据敌人名称关键词匹配颜色
    const colorMap = [
        { keywords: ['狼', '豹', '狮'], r: 0.5, g: 0.5, b: 0.55 },
        { keywords: ['熊', '牛'], r: 0.45, g: 0.28, b: 0.15 },
        { keywords: ['蛇', '蜥', '虫', '蠕'], r: 0.25, g: 0.6, b: 0.2 },
        { keywords: ['火', '熔岩', '凤凰'], r: 0.9, g: 0.3, b: 0.1 },
        { keywords: ['冰', '雪', '霜'], r: 0.6, g: 0.82, b: 0.95 },
        { keywords: ['龙', '麒麟'], r: 0.35, g: 0.15, b: 0.55 },
        { keywords: ['树', '花', '藤', '木'], r: 0.2, g: 0.5, b: 0.15 },
        { keywords: ['水', '蛟', '鲛', '鱼', '蟹', '虾', '龟'], r: 0.15, g: 0.4, b: 0.7 },
        { keywords: ['沙', '沙漠'], r: 0.85, g: 0.75, b: 0.55 },
        { keywords: ['石', '岩', '山'], r: 0.55, g: 0.52, b: 0.48 },
        { keywords: ['蝙蝠', '幽灵', '暗影', '洞'], r: 0.3, g: 0.2, b: 0.4 },
        { keywords: ['仙', '天', '云', '鹤'], r: 0.9, g: 0.85, b: 0.95 },
        { keywords: ['妖', '精', '怪', '魔'], r: 0.6, g: 0.2, b: 0.3 },
    ];
    let bodyColor = { r: 0.8, g: 0.2, b: 0.2 };
    for (const entry of colorMap) {
        if (entry.keywords.some(kw => enemyName.includes(kw))) {
            bodyColor = entry;
            break;
        }
    }

    let color;
    if (isBoss) {
        color = new BABYLON.Color3(0.8, 0.2, 0.8);
    } else if (isElite) {
        color = new BABYLON.Color3(0.9, 0.75, 0.1);
    } else {
        color = new BABYLON.Color3(bodyColor.r, bodyColor.g, bodyColor.b);
    }

    const material = new BABYLON.StandardMaterial("enemyBattleMaterial_" + Date.now(), scene);
    material.diffuseColor = color;
    material.specularColor = new BABYLON.Color3(0.1, 0.1, 0.1);
    material.specularPower = 32;
    if (isBoss) {
        material.emissiveColor = new BABYLON.Color3(0.2, 0.05, 0.2);
    } else if (isElite) {
        material.emissiveColor = new BABYLON.Color3(0.15, 0.12, 0.02);
    }

    const enemyGroup = new BABYLON.TransformNode("enemyBattleGroup", scene);

    // 根据动物类别构建外形
    this.buildEnemyByCategory(enemyGroup, category, material, scene);

    // Boss额外添加角
    if (isBoss) {
        const hornMat = new BABYLON.StandardMaterial("battleHornMat", scene);
        hornMat.diffuseColor = new BABYLON.Color3(0.8, 0.7, 0.3);
        const horn1 = BABYLON.MeshBuilder.CreateCylinder("battleHorn1", { diameterTop: 0.1, diameterBottom: 0.3, height: 0.8, tessellation: 6 }, scene);
        horn1.parent = enemyGroup;
        horn1.position.set(-0.4, 2.2, 0);
        horn1.rotation.z = -0.3;
        horn1.material = hornMat;
        const horn2 = BABYLON.MeshBuilder.CreateCylinder("battleHorn2", { diameterTop: 0.1, diameterBottom: 0.3, height: 0.8, tessellation: 6 }, scene);
        horn2.parent = enemyGroup;
        horn2.position.set(0.4, 2.2, 0);
        horn2.rotation.z = 0.3;
        horn2.material = hornMat;
    }

    // 应用类型缩放
    enemyGroup.scaling.setAll(scale);

    // 设置位置（右侧）
    enemyGroup.position.x = this.battle3D.enemyStartX;
    // 飞行类敌人（鸟、幽灵）稍微浮空，其他敌人站在地面上
    const isFlying = category === 'BIRD' || category === 'GHOST';
    enemyGroup.position.y = isFlying ? -0.7 : -1;
    enemyGroup.position.z = 0;

    // 存储敌人模型和是否飞行标记
    this.battle3D.enemy = enemyGroup;
    this.battle3D.enemyIsFlying = isFlying;

    // ✅ 添加鼠标悬停提示（仅在战斗场景）
    // 注意：TransformNode 不能直接添加 ActionManager，需要为其子mesh添加
    if (this.transientState.battle.inBattle && this.battle3D.scene && enemyGroup) {
        console.log('✅ 战斗场景：为敌人的子mesh添加ActionManager');

        // 获取所有子mesh
        const childMeshes = enemyGroup.getChildMeshes();
        console.log(`📦 敌人模型有 ${childMeshes.length} 个子mesh`);

        if (childMeshes.length > 0) {
            // 为每个子mesh添加ActionManager
            childMeshes.forEach((mesh, index) => {
                mesh.actionManager = new BABYLON.ActionManager(this.battle3D.scene);

                // 鼠标进入
                mesh.actionManager.registerAction(new BABYLON.ExecuteCodeAction(
                    BABYLON.ActionManager.OnPointerOverTrigger,
                    () => {
                        console.log(`🖱️ 战斗场景：鼠标移到敌人mesh[${index}]身上`);
                        this.showBattleTooltip('enemy');
                    }
                ));

                // 鼠标离开
                mesh.actionManager.registerAction(new BABYLON.ExecuteCodeAction(
                    BABYLON.ActionManager.OnPointerOutTrigger,
                    () => {
                        console.log(`🖱️ 战斗场景：鼠标离开敌人mesh[${index}]`);
                        this.hideBattleTooltip();
                    }
                ));
            });
        } else {
            console.warn('⚠️ 敌人模型没有子mesh，无法添加ActionManager');
        }
    }
};

// 创建血条
EndlessCultivationGame.prototype.createHealthBars = function() {
    // 确保battle3D存在
    if (!this.battle3D) {
        console.error('createHealthBars: battle3D不存在');
        return;
    }

    // 玩家血条/灵力条挂在玩家头顶上方。头顶高度由模型决定（纸片人立绘比积木人高），
    // createPlayerModel 会写入 battle3D.playerTopY；缺失时按积木人的头顶高度兜底。
    const topY = (typeof this.battle3D.playerTopY === 'number') ? this.battle3D.playerTopY : BLOCKY_PLAYER_TOP_Y;

    // 创建玩家血条（红色）
    const playerHealthBar = this.createHealthBar(0xff0000); // 红色血条
    playerHealthBar.position.x = 0;
    playerHealthBar.position.y = topY + 0.45; // 血条在头顶上方
    playerHealthBar.position.z = 0;
    playerHealthBar.isVisible = true; // 确保血条可见
    if (this.battle3D.player) {
        playerHealthBar.parent = this.battle3D.player;
    }
    this.battle3D.playerHealthBar = playerHealthBar;

    // 创建玩家灵力条（蓝色）
    const playerEnergyBar = this.createHealthBar(0x0000ff); // 蓝色灵力条
    playerEnergyBar.position.x = 0;
    playerEnergyBar.position.y = topY + 0.3; // 灵力条紧贴血条下方
    playerEnergyBar.position.z = 0;
    playerEnergyBar.isVisible = true; // 确保灵力条可见
    if (this.battle3D.player) {
        playerEnergyBar.parent = this.battle3D.player;
    }
    this.battle3D.playerEnergyBar = playerEnergyBar;

    // 创建敌人血条（红色）
    if (this.battle3D.enemy) {
        // 根据敌人类型获取缩放倍率（用于反缩放血条）
        const enemy = this.transientState.enemy;
        const isBoss = enemy && (enemy.name.startsWith('BOSS') || enemy.isBoss);
        const isElite = enemy && (enemy.name.startsWith('精英') || enemy.isElite);
        const scale = isBoss ? SIZES.ENEMY_SCALE_BOSS : (isElite ? SIZES.ENEMY_SCALE_ELITE : SIZES.ENEMY_SCALE_NORMAL);

        // 根据敌人类别确定血条高度
        const baseName = enemy && (enemy.baseName || enemy.name.replace(/^(BOSS|精英)/, ''));
        const category = this.getEnemyCategory ? this.getEnemyCategory(baseName || '') : 'HUMANOID';
        const healthBarY = SIZES.getHealthBarY(category);

        // 血条反缩放，保持视觉大小一致
        const enemyHealthBar = this.createHealthBar(0xff0000);
        enemyHealthBar.scaling.x = 0.5 / scale;
        enemyHealthBar.scaling.y = 1.0 / scale;
        enemyHealthBar.scaling.z = 0.5 / scale;
        enemyHealthBar.position.x = 0;
        enemyHealthBar.position.y = healthBarY;
        enemyHealthBar.position.z = 0;
        enemyHealthBar.isVisible = true;
        enemyHealthBar.parent = this.battle3D.enemy;
        this.battle3D.enemyHealthBar = enemyHealthBar;

        // 创建敌人灵力条（蓝色，Boss专用）
        if (this.transientState.enemy && (this.transientState.enemy.isBoss || this.transientState.enemy.energy > 0)) {
            const enemyEnergyBar = this.createHealthBar(0x0000ff);
            enemyEnergyBar.scaling.x = 0.5 / scale;
            enemyEnergyBar.scaling.y = 1.0 / scale;
            enemyEnergyBar.scaling.z = 0.5 / scale;
            enemyEnergyBar.position.x = 0;
            enemyEnergyBar.position.y = healthBarY - 0.15; // 略低于血条
            enemyEnergyBar.position.z = 0;
            enemyEnergyBar.isVisible = true;
            enemyEnergyBar.parent = this.battle3D.enemy;
            this.battle3D.enemyEnergyBar = enemyEnergyBar;
        }
    }

    this.updateHealthBars();

};

// 创建单个血条（简单的2D平面血条）
EndlessCultivationGame.prototype.createHealthBar = function(color = 0xff0000) {
    if (!this.battle3D || !this.battle3D.scene) {
        console.error('createHealthBar: battle3D或scene不存在');
        return;
    }

    // 创建血条填充（没有背景）
    const fill = BABYLON.MeshBuilder.CreatePlane("healthBarFill", { width: 1.0, height: 0.15 }, this.battle3D.scene);
    const fillMaterial = new BABYLON.StandardMaterial("healthBarFillMaterial", this.battle3D.scene);
    
    // 直接使用Color3构造函数设置颜色
    if (color === 0xff0000) {
        // 红色血条
        fillMaterial.diffuseColor = new BABYLON.Color3(1, 0, 0);
        fillMaterial.emissiveColor = new BABYLON.Color3(0.5, 0, 0);
    } else if (color === 0x0000ff) {
        // 蓝色灵力条
        fillMaterial.diffuseColor = new BABYLON.Color3(0, 0, 1);
        fillMaterial.emissiveColor = new BABYLON.Color3(0, 0, 0.5);
    } else {
        // 其他颜色
        const hexColor = '#' + color.toString(16).padStart(6, '0');
        console.log('createHealthBar: 颜色转换', color, '->', hexColor);
        fillMaterial.diffuseColor = BABYLON.Color3.FromHexString(hexColor);
        fillMaterial.emissiveColor = BABYLON.Color3.FromHexString(hexColor);
    }
    
    fillMaterial.alpha = 1.0;
    fill.material = fillMaterial;
    fill.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
    fill.renderingGroupId = 1; // 使用渲染组1，确保血条在场景物体之上
    fill.isPickable = false;
    fill.isVisible = true;
    
    // 设置锚点在左边，这样缩放时会从右边开始减少
    fill.setPivotPoint(new BABYLON.Vector3(-0.5, 0, 0));

    // 存储填充部分用于后续更新
    fill.fill = fill; // 自己作为填充部分

    return fill;
};

// 更新血条显示（战斗场景。探险场景的敌人血条由 qmap.js 的 updateHealthBars 覆盖，不走这里）
EndlessCultivationGame.prototype.updateHealthBars = function() {
    if (!this.battle3D) {
        return;
    }

    const isBattleScene = this.transientState.battle && this.transientState.battle.inBattle;

    // 使用公共方法获取实际最大血量
    const actualMaxHp = this.getActualStats().maxHp;

    // 更新玩家血条
    if (this.battle3D.playerHealthBar) {
        const playerHealthPercent = Math.max(0, this.persistentState.player.hp / actualMaxHp);
        this.battle3D.playerHealthBar.scaling.x = playerHealthPercent;
        this.battle3D.playerHealthBar.position.x = 0; // 固定位置，从左边开始减少
    }

    // 更新玩家灵力条
    if (this.battle3D.playerEnergyBar) {
        const actualMaxEnergy = this.getActualStats().maxEnergy || this.persistentState.player.maxEnergy;
        const playerEnergyPercent = Math.max(0, this.persistentState.player.energy / actualMaxEnergy);
        this.battle3D.playerEnergyBar.scaling.x = playerEnergyPercent;
        this.battle3D.playerEnergyBar.position.x = 0; // 固定位置，从左边开始减少
    }

    // ✅ 多敌人战斗场景：更新每个敌人的血条
    if (isBattleScene && this.transientState.battle.battleMode === 'multi' && this.battle3D.battleEnemies) {
        const enemies = this.transientState.enemies;
        if (enemies) {
            enemies.forEach((enemy, i) => {
                const mesh = this.battle3D.battleEnemies[i];
                if (mesh && mesh.metadata && mesh.metadata.healthBar) {
                    const hb = mesh.metadata.healthBar;
                    if (enemy.hp <= 0) {
                        hb.isVisible = false;
                    } else {
                        hb.isVisible = true;
                        const percent = Math.max(0, enemy.hp / enemy.maxHp);
                        const eScale = enemy.isBoss ? SIZES.ENEMY_SCALE_BOSS :
                                      (enemy.isElite ? SIZES.ENEMY_SCALE_ELITE : SIZES.ENEMY_SCALE_NORMAL);
                        hb.scaling.x = percent * (0.5 / eScale) * (1 / (0.5 / eScale)); // 还原原始宽度比例
                    }
                }
            });
        }
    }

    // ✅ 战斗场景：更新当前选中敌人的血条
    if (isBattleScene && this.transientState.enemy && this.transientState.enemy.name) {
        // 获取战斗场景敌人缩放倍率
        const bScale = String(this.transientState.enemy.name).startsWith('BOSS') ? SIZES.ENEMY_SCALE_BOSS :
                      (String(this.transientState.enemy.name).startsWith('精英') ? SIZES.ENEMY_SCALE_ELITE : SIZES.ENEMY_SCALE_NORMAL);

        // ✅ 如果敌人已被击败，隐藏血条和蓝条
        if (this.battle3D && this.battle3D.enemyDefeated) {
            if (this.battle3D.enemyHealthBar) {
                this.battle3D.enemyHealthBar.isVisible = false;
            }
            if (this.battle3D.enemyEnergyBar) {
                this.battle3D.enemyEnergyBar.isVisible = false;
            }
            return;
        }

        if (this.battle3D.enemyHealthBar) {
            // 确保血条可见
            this.battle3D.enemyHealthBar.isVisible = true;
            // 检查HP是否有效（注意：hp=0是有效值，只有null/undefined才无效）
            if (this.transientState.enemy.hp === null || this.transientState.enemy.hp === undefined ||
                this.transientState.enemy.maxHp === null || this.transientState.enemy.maxHp === undefined) {
                // 只在首次发现时输出警告
                if (!this._invalidEnemyHpWarned) {
                    console.warn('敌人HP数据无效:', this.transientState.enemy.name, this.transientState.enemy);
                    this._invalidEnemyHpWarned = true;
                }
                return;
            }

            const enemyHealthPercent = Math.max(0, this.transientState.enemy.hp / this.transientState.enemy.maxHp);
            this.battle3D.enemyHealthBar.scaling.x = enemyHealthPercent / bScale;
            this.battle3D.enemyHealthBar.position.x = 0;
        }

        if (this.battle3D.enemyEnergyBar) {
            // 确保蓝条可见
            this.battle3D.enemyEnergyBar.isVisible = true;
            const enemyEnergyPercent = Math.max(0, this.transientState.enemy.energy / (this.transientState.enemy.maxEnergy || 100));
            this.battle3D.enemyEnergyBar.scaling.x = enemyEnergyPercent / bScale;
            this.battle3D.enemyEnergyBar.position.x = 0;
        }
    }

    // ✅ 更新护盾特效显示/隐藏（仅与护盾值关联）
    // 注意：defenseEffect（黄色球体）由防御状态单独管理，在受击消耗时移除
    const hasShield = this.persistentState.player.shieldValue && this.persistentState.player.shieldValue > 0;

    if (hasShield) {
        // 有护盾值，确保护盾特效存在
        if (!this.battle3D.defenseShield && typeof this.createDefenseEffect === 'function') {
            this.createDefenseEffect();
        }
    } else {
        // 没有护盾值，只移除护盾特效（不影响防御状态特效）
        if (this.battle3D.defenseShield && typeof this.removeShieldEffect === 'function') {
            this.removeShieldEffect();
        }
    }

    // 更新宠物血条面板
    if (this.petSystem && this.transientState.pets && this.transientState.pets.length > 0) {
        this.petSystem.updatePetHealthPanel();
    }

    // ✅ 更新宠物3D头顶血条/能量条
    if (this.battle3D.petHealthBar && this.transientState.pets && this.transientState.pets.length > 0) {
        const pet = this.transientState.pets[0];
        const petScale = 0.6; // 宠物缩放

        // 血条（绿色）
        if (pet.hp <= 0) {
            this.battle3D.petHealthBar.isVisible = false;
        } else {
            this.battle3D.petHealthBar.isVisible = true;
            const hpPercent = Math.max(0, pet.hp / pet.maxHp);
            this.battle3D.petHealthBar.scaling.x = hpPercent * (0.5 / petScale);
            this.battle3D.petHealthBar.position.x = 0;
        }

        // 能量条（蓝色）
        if (this.battle3D.petEnergyBar) {
            if (pet.hp <= 0) {
                this.battle3D.petEnergyBar.isVisible = false;
            } else {
                this.battle3D.petEnergyBar.isVisible = true;
                const epPercent = Math.max(0, (pet.energy || 0) / (pet.maxEnergy || 100));
                this.battle3D.petEnergyBar.scaling.x = epPercent * (0.5 / petScale);
                this.battle3D.petEnergyBar.position.x = 0;
            }
        }
    }
};