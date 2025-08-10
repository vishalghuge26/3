/* main.js - Phaser 3 4-lane car dodger
   Uses local audio files in assets/sounds/
*/
const WIDTH = 540;
const HEIGHT = 760;

const config = {
  type: Phaser.AUTO,
  parent: 'game-container',
  width: WIDTH,
  height: HEIGHT,
  backgroundColor: 0x87c08c,
  physics: {
    default: 'arcade',
    arcade: { debug: false }
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH
  },
  scene: [PreloadScene, PlayScene, GameOverScene]
};

function PreloadScene() {}
function PlayScene() {}
function GameOverScene() {}

PreloadScene = new Phaser.Class({
  Extends: Phaser.Scene,
  initialize: function PreloadScene(){ Phaser.Scene.call(this, { key: 'PreloadScene' }); },
  preload: function() {
    const w = this.scale.width, h = this.scale.height;
    this.cameras.main.setBackgroundColor(0x7bbf88);
    this.add.text(w*0.5, h*0.4, 'Loading...', { font: '22px Arial', color:'#083a17' }).setOrigin(0.5);

    // load audio files
    this.load.audio('bgm', 'assets/sounds/bgm.wav');
    this.load.audio('whoosh', 'assets/sounds/whoosh.wav');
    this.load.audio('coin', 'assets/sounds/coin.wav');
    this.load.audio('crash', 'assets/sounds/crash.wav');

    // simulate progress for procedural graphics
    const barBg = this.add.rectangle(w*0.5, h*0.5, w*0.6, 28, 0xffffff).setOrigin(0.5).setStrokeStyle(2, 0x083a17);
    const bar = this.add.rectangle((w*0.5)-(w*0.6)/2, h*0.5, 4, 24, 0x2b9a3b).setOrigin(0,0.5);

    this.load.on('progress', (p)=> {
      bar.width = (w*0.6 - 8) * p;
    });
    this.load.on('complete', ()=> {
      this.time.delayedCall(240, ()=> this.scene.start('PlayScene'));
    });
  }
});

PlayScene = new Phaser.Class({
  Extends: Phaser.Scene,
  initialize: function PlayScene(){ Phaser.Scene.call(this, { key: 'PlayScene' }); },
  create: function() {
    // audio
    this.bgm = this.sound.add('bgm', { loop: true, volume: 0.45 });
    this.whooshSfx = this.sound.add('whoosh', { volume: 0.9 });
    this.coinSfx = this.sound.add('coin', { volume: 0.9 });
    this.crashSfx = this.sound.add('crash', { volume: 0.9 });
    this.bgm.play();

    // game state
    this.laneCount = 4;
    this.score = 0;
    this.baseEnemySpeed = 160;
    this.spawnTimerMin = 800;
    this.spawnTimerMax = 1200;
    this.coinChance = 0.12;
    this.isGameOver = false;
    this.speedMultiplier = 1;

    const W = this.scale.width, H = this.scale.height;
    this.roadWidth = Math.min(W * 0.56, 320);
    this.roadX = W/2 - this.roadWidth/2;
    const laneW = this.roadWidth / this.laneCount;
    this.laneX = [];
    for (let i=0;i<this.laneCount;i++){
      this.laneX.push(this.roadX + laneW*(i) + laneW*0.5);
    }

    // generate textures procedurally (similar to previous)
    this.createProceduralTextures();

    this.road = this.add.tileSprite(W/2, H/2, this.roadWidth, H*1.5, 'tex_road');
    this.leftGrass = this.add.tileSprite(this.roadX - (W - this.roadX)/2, H/2, (W - this.roadWidth)/2, H*1.5, 'tex_grass');
    this.rightGrass = this.add.tileSprite(this.roadX + this.roadWidth + (W - this.roadX - this.roadWidth)/2, H/2, (W - this.roadWidth)/2, H*1.5, 'tex_grass');

    this.treeGroup = this.add.group();
    this.spawnInitialTrees();

    this.playerLane = 1;
    this.player = this.physics.add.image(this.laneX[this.playerLane], H*0.78, 'tex_player');
    this.player.setDepth(4); this.player.setSize(40,70); this.player.setImmovable(true); this.player.setCollideWorldBounds(true);

    this.enemies = this.physics.add.group();
    this.coins = this.physics.add.group();

    this.physics.add.overlap(this.player, this.coins, this.collectCoin, null, this);
    this.physics.add.overlap(this.player, this.enemies, this.playerHit, null, this);

    this.nextSpawn = 0;
    this.cursors = this.input.keyboard.createCursorKeys();

    this.setupMobileControls();

    this.scoreText = document.getElementById('score');
    this.highText = document.getElementById('highscore');
    this.highScore = parseInt(localStorage.getItem('phaser_car_highscore') || '0', 10);
    this.updateHud();

    const muteBtn = document.getElementById('muteBtn');
    muteBtn.addEventListener('click', ()=> {
      if (this.sound.mute) {
        this.sound.mute = false; muteBtn.textContent = '🔈';
      } else {
        this.sound.mute = true; muteBtn.textContent = '🔇';
      }
    });

    this.playerShadow = this.add.ellipse(this.player.x, this.player.y + 34, 48, 20, 0x000000, 0.12).setDepth(3);
    this.scoreTimer = this.time.addEvent({ delay: 600, loop: true, callback: ()=> {
      if (!this.isGameOver) this.addScore(1);
    }});

    this.time.delayedCall(700, ()=> {
      if (!this.sys.game.device.os.desktop) return;
      const hint = this.add.text(W*0.5, H*0.94, 'Use ← → or tap the triangles', { font: '14px Arial', color:'#062e11' }).setOrigin(0.5);
      hint.setDepth(12);
      this.tweens.add({ targets: hint, alpha:0, delay:2800, duration:800, onComplete: ()=> hint.destroy() });
    });
  },

  update: function(time, delta) {
    if (this.isGameOver) return;
    const scrollSpeed = (this.baseEnemySpeed + this.score*2) * (delta/1000) * this.speedMultiplier;
    this.road.tilePositionY += scrollSpeed;
    this.leftGrass.tilePositionY += scrollSpeed * 0.45;
    this.rightGrass.tilePositionY += scrollSpeed * 0.45;

    this.treeGroup.children.iterate(t=> {
      t.y += scrollSpeed * 0.6;
      if (t.y > this.scale.height + 60) {
        t.y = -40 - Math.random()*120;
        t.x = (Math.random()<0.5) ? (this.roadX - 40 - Math.random()*50) : (this.roadX + this.roadWidth + 40 + Math.random()*50);
      }
    });

    this.enemies.children.iterate(e=>{
      e.setVelocityY((this.baseEnemySpeed + this.score*2) * this.speedMultiplier);
      if (e.y > this.scale.height + 80) e.destroy();
    });

    this.coins.children.iterate(c=>{
      c.setVelocityY((this.baseEnemySpeed + this.score*2) * this.speedMultiplier * 0.9);
      if (c.y > this.scale.height + 80) c.destroy();
    });

    if (time > this.nextSpawn) {
      this.spawnRoadActor();
      this.nextSpawn = time + Phaser.Math.Between(this.spawnTimerMin, this.spawnTimerMax);
    }

    if (Phaser.Input.Keyboard.JustDown(this.cursors.left)) this.movePlayer(-1);
    else if (Phaser.Input.Keyboard.JustDown(this.cursors.right)) this.movePlayer(1);

    this.playerShadow.x = this.player.x;
    this.playerShadow.y = this.player.y + 34;
  },

  createProceduralTextures() {
    const G = this.make.graphics({x:0,y:0,add:false});
    const W = 200, H = 800;
    G.clear();
    G.fillStyle(0x3a3a3a,1); G.fillRect(0,0,W,H);
    G.lineStyle(6, 0xffffff,1);
    const dashH = 28;
    for (let y=20;y<H;y+=dashH*2){ G.beginPath(); G.moveTo(W*0.5, y); G.lineTo(W*0.5, y+dashH); G.strokePath(); }
    G.lineStyle(4,0xffffff,0.35); G.strokeRect(8,0,W-8,H);
    G.generateTexture('tex_road', W, H);

    G.clear(); G.fillStyle(0x8fd48f,1); G.fillRect(0,0,W,200);
    for (let i=0;i<10;i++){ G.fillStyle(0x7bbf7a, Math.random()*0.14 + 0.06); G.fillRect(i*20, Math.random()*200, 10, 200); }
    G.generateTexture('tex_grass', W, 240);

    const carW=80, carH=130;
    G.clear(); G.fillStyle(0xff5a5a,1); G.fillRoundedRect(0,0,carW,carH,12);
    G.fillStyle(0x1f6aa5,1); G.fillRoundedRect(10,18,carW-20,36,8);
    G.fillStyle(0xffd67a,1); G.fillRect(carW*0.3, carH*0.62, carW*0.4, 10);
    G.fillStyle(0x111111,1); G.fillEllipse(14, carH*0.25, 14, 24); G.fillEllipse(carW-14, carH*0.25, 14, 24);
    G.fillEllipse(14, carH*0.82, 14, 24); G.fillEllipse(carW-14, carH*0.82, 14, 24);
    G.fillStyle(0x000000,0.06); G.fillRoundedRect(2,2,carW-4,carH-4,12);
    G.generateTexture('tex_player', carW, carH);

    const colors = [0x4a90e2, 0xf2a541, 0x7ed321, 0xcf6be8];
    colors.forEach((col, idx)=> {
      const name = `tex_enemy_${idx}`;
      G.clear(); G.fillStyle(col,1); G.fillRoundedRect(0,0,carW,carH,12);
      G.fillStyle(0x16324a,1); G.fillRoundedRect(10,18,carW-20,36,8);
      G.fillStyle(0x111111,0.85); G.fillRect(carW*0.3, carH*0.75, carW*0.4, 8);
      G.generateTexture(name, carW, carH);
    });

    const coinR = 22;
    G.clear(); G.fillStyle(0xffd24d,1); G.fillCircle(coinR, coinR, coinR);
    G.fillStyle(0xfff9d1,0.6); G.fillEllipse(coinR-6, coinR-6, 20, 10);
    G.lineStyle(3, 0xd7a100, 1); G.strokeCircle(coinR, coinR, coinR-2);
    G.generateTexture('tex_coin', coinR*2, coinR*2);

    const tW = 64, tH = 96;
    G.clear(); G.fillStyle(0x7bbf50,1); G.fillEllipse(tW*0.5, tH*0.45, 56, 56);
    G.fillStyle(0x5e8c3a,1); G.fillEllipse(tW*0.42, tH*0.4, 32, 36);
    G.fillStyle(0x5b3b21,1); G.fillRect(tW*0.45, tH*0.6, 8, 28);
    G.generateTexture('tex_tree', tW, tH);

    G.clear(); G.fillStyle(0x000000, 0.18); G.fillEllipse(0,0,80,30);
    G.generateTexture('tex_shadow', 80, 30);
  },

  spawnInitialTrees() {
    const W = this.scale.width, H = this.scale.height;
    for (let i=0;i<6;i++){
      const side = (Math.random()<0.5) ? 'left' : 'right';
      const x = (side === 'left') ? (this.roadX - 40 - Math.random()*60) : (this.roadX + this.roadWidth + 40 + Math.random()*60);
      const y = Math.random()*H - 40;
      const t = this.add.image(x, y, 'tex_tree'); t.setDepth(1); this.treeGroup.add(t);
    }
  },

  spawnRoadActor() {
    const laneIndex = Phaser.Math.Between(0, this.laneCount - 1);
    const laneX = this.laneX[laneIndex];
    const y = -80;
    if (Math.random() < this.coinChance) {
      const coin = this.physics.add.image(laneX, y, 'tex_coin'); coin.setDepth(3);
      coin.setVelocityY((this.baseEnemySpeed + this.score*2) * this.speedMultiplier * 0.9);
      coin.setData('isCoin', true); coin.setCircle(20); this.coins.add(coin);
    } else {
      const texIndex = Phaser.Math.Between(0,3);
      const enemy = this.physics.add.image(laneX, y, `tex_enemy_${texIndex}`); enemy.setDepth(3);
      enemy.setVelocityY((this.baseEnemySpeed + this.score*2) * this.speedMultiplier);
      enemy.setSize(48,110); enemy.setOrigin(0.5,0.5); enemy.setData('isEnemy', true); this.enemies.add(enemy);
    }
  },

  movePlayer(dir) {
    if (this.isGameOver) return;
    const targetLane = Phaser.Math.Clamp(this.playerLane + dir, 0, this.laneCount - 1);
    if (targetLane === this.playerLane) return;
    this.playerLane = targetLane;
    this.tweens.add({
      targets: [this.player, this.playerShadow],
      x: this.laneX[targetLane],
      duration: 220,
      ease: 'Power2',
      onStart: ()=> { this.whooshSfx.play(); },
      onUpdate: (t)=> {
        // tilt effect
        const progress = t.progress;
        const tilt = Phaser.Math.Interpolation.Linear([0, (dir * -12)], progress);
        this.player.setAngle(tilt);
      },
      onComplete: ()=> { this.player.setAngle(0); }
    });
  },

  setupMobileControls() {
    const leftBtn = document.getElementById('leftBtn');
    const rightBtn = document.getElementById('rightBtn');
    leftBtn.addEventListener('touchstart', (e) => { e.preventDefault(); this.movePlayer(-1); });
    leftBtn.addEventListener('mousedown', (e) => { e.preventDefault(); this.movePlayer(-1); });
    rightBtn.addEventListener('touchstart', (e) => { e.preventDefault(); this.movePlayer(1); });
    rightBtn.addEventListener('mousedown', (e) => { e.preventDefault(); this.movePlayer(1); });
    [leftBtn, rightBtn].forEach(b => {
      b.addEventListener('touchend', (e)=> e.preventDefault());
      b.addEventListener('mouseup', (e)=> e.preventDefault());
    });
  },

  collectCoin(player, coin) {
    if (this.isGameOver) return;
    coin.destroy();
    this.addScore(10);
    this.coinSfx.play();
    // particle sparkle
    const p = this.add.particles('tex_coin');
    const emitter = p.createEmitter({
      x: coin.x, y: coin.y, speed: { min: -120, max: 120 }, lifespan: 500, scale: { start: 0.8, end: 0 }, quantity: 8
    });
    this.time.delayedCall(420, ()=> { p.destroy(); });
  },

  playerHit(player, enemy) {
    if (this.isGameOver) return;
    this.isGameOver = true;
    this.crashSfx.play();
    this.bgm.stop();
    this.cameras.main.shake(400, 0.02);
    this.cameras.main.fadeOut(700, 80, 10, 10);
    this.physics.pause();
    this.time.delayedCall(850, ()=> {
      this.scene.start('GameOverScene', { finalScore: this.score });
    });
  },

  addScore(amount) {
    this.score += amount;
    this.speedMultiplier = 1 + Math.floor(this.score/20) * 0.06;
    this.updateHud();
  },

  updateHud() {
    this.scoreText.textContent = 'Score: ' + this.score;
    this.highScore = parseInt(localStorage.getItem('phaser_car_highscore') || '0', 10);
    this.highText.textContent = 'High: ' + this.highScore;
  }
});

GameOverScene = new Phaser.Class({
  Extends: Phaser.Scene,
  initialize: function GameOverScene(){ Phaser.Scene.call(this, { key: 'GameOverScene' }); },
  init: function(data){ this.finalScore = data.finalScore || 0; },
  create: function() {
    const W = this.scale.width, H = this.scale.height;
    const oldHigh = parseInt(localStorage.getItem('phaser_car_highscore') || '0', 10);
    if (this.finalScore > oldHigh) localStorage.setItem('phaser_car_highscore', this.finalScore);

    const overlay = this.add.rectangle(W/2, H/2, W*0.72, H*0.38, 0xffffff).setStrokeStyle(2, 0x083a17).setDepth(20);
    overlay.setOrigin(0.5);
    const title = this.add.text(W/2, H/2 - 48, 'Game Over', { font: '36px Arial', color:'#081f10', fontWeight:800 }).setOrigin(0.5).setDepth(21);
    const scoreText = this.add.text(W/2, H/2 - 6, `Score: ${this.finalScore}`, { font: '22px Arial', color:'#083a17' }).setOrigin(0.5).setDepth(21);
    const high = parseInt(localStorage.getItem('phaser_car_highscore') || '0', 10);
    const highText = this.add.text(W/2, H/2 + 26, `High score: ${high}`, { font: '18px Arial', color:'#083a17' }).setOrigin(0.5).setDepth(21);

    const btn = this.add.rectangle(W/2, H/2 + 80, 140, 44, 0x58a6ff).setDepth(21).setInteractive({ useHandCursor: true });
    const btnText = this.add.text(W/2, H/2 + 80, 'Restart', { font: '18px Arial', color:'#fff', fontWeight:700 }).setOrigin(0.5).setDepth(22);
    btn.on('pointerdown', ()=> { this.scene.start('PlayScene'); });
  }
});

const game = new Phaser.Game(config);

// resume audio on first gesture (for browsers)
document.addEventListener('pointerdown', function initAudio() {
  try { game.sound.context.resume(); } catch(e) {}
  document.removeEventListener('pointerdown', initAudio);
}, { once: true });
