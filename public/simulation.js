class MechanoregulationCore {
  constructor(config) {
    this.gridSize = config.gridSize || 20;
    this.cols = this.gridSize * 2;
    this.fractureGap = config.fractureGap || 5;
    this.stiffnessFixation = config.stiffnessFixation || 1000;
    this.loadingStartDay = config.loadingStartDay || 7;
    this.loadingForce = config.loadingForce || 200;

    this.maxSafeMicromotion = 2.0;
    this.dangerMicromotion = 4.0;

    this.currentDay = 0;
    this.micromotion = 0;
    this.gapStrain = 0;

    this.callus = this._initCallus();
    this.stressField = this._initField();
    this.strainField = this._initField();

    this.tissueResponseCurves = this._defineTissueResponseCurves();
  }

  _initCallus() {
    const callus = [];
    for (let i = 0; i < this.gridSize; i++) {
      callus[i] = [];
      for (let j = 0; j < this.cols; j++) {
        callus[i][j] = {
          tissue: 'hematoma',
          stiffness: 0.01,
          elastic_modulus: 0.001,
          density: 0.01,
          damage: 0,
          strain: 0,
          tissueActivation: this._createEmptyActivation()
        };
      }
    }
    return callus;
  }

  _initField() {
    const field = [];
    for (let i = 0; i < this.gridSize; i++) {
      field[i] = [];
      for (let j = 0; j < this.cols; j++) {
        field[i][j] = 0;
      }
    }
    return field;
  }

  _createEmptyActivation() {
    return {
      fibrous: 0,
      fibrocartilage: 0,
      cartilage: 0,
      osteoid: 0,
      bone: 0,
      hematoma: 0,
      granulation: 0
    };
  }

  _defineTissueResponseCurves() {
    return {
      fibrous: { 
        peak: 0.25, width: 0.15, 
        minStrain: 0.15, maxStrain: 1.0,
        maxStiffness: 5, maxElasticModulus: 1.0, maxDensity: 0.3,
        color: 'rgba(231, 76, 60, ALPHA)' 
      },
      fibrocartilage: { 
        peak: 0.12, width: 0.08,
        minStrain: 0.05, maxStrain: 0.20,
        maxStiffness: 60, maxElasticModulus: 15, maxDensity: 0.65,
        color: 'rgba(155, 89, 182, ALPHA)' 
      },
      cartilage: { 
        peak: 0.05, width: 0.035,
        minStrain: 0.015, maxStrain: 0.08,
        maxStiffness: 100, maxElasticModulus: 20, maxDensity: 0.75,
        color: 'rgba(243, 156, 18, ALPHA)' 
      },
      osteoid: { 
        peak: 0.01, width: 0.008,
        minStrain: 0.002, maxStrain: 0.02,
        maxStiffness: 250, maxElasticModulus: 100, maxDensity: 0.85,
        color: 'rgba(236, 240, 241, ALPHA)' 
      },
      bone: { 
        peak: 0.002, width: 0.002,
        minStrain: 0, maxStrain: 0.005,
        maxStiffness: 500, maxElasticModulus: 500, maxDensity: 1.0,
        color: 'rgba(149, 165, 166, ALPHA)' 
      },
      hematoma: { 
        peak: 0.50, width: 0.40,
        minStrain: 0, maxStrain: 1.0,
        maxStiffness: 0.01, maxElasticModulus: 0.001, maxDensity: 0.02,
        color: 'rgba(139, 0, 0, ALPHA)' 
      },
      granulation: { 
        peak: 0.18, width: 0.12,
        minStrain: 0.05, maxStrain: 0.35,
        maxStiffness: 0.8, maxElasticModulus: 0.08, maxDensity: 0.18,
        color: 'rgba(255, 99, 71, ALPHA)' 
      }
    };
  }

  _gaussianActivation(strain, peak, width) {
    if (strain <= 0) return 0;
    const normalized = Math.log10(Math.max(strain, 1e-6));
    const peakLog = Math.log10(peak);
    const widthLog = Math.log10(peak + width) - peakLog;
    const exponent = -0.5 * Math.pow((normalized - peakLog) / widthLog, 2);
    return Math.exp(exponent);
  }

  _calculateContinuousActivation(strain, curve) {
    if (strain <= curve.minStrain && curve.minStrain > 0) {
      const decay = Math.exp(-Math.pow((strain - curve.minStrain) / (curve.minStrain * 0.5), 2));
      return this._gaussianActivation(strain, curve.peak, curve.width) * decay;
    }
    
    if (strain > curve.maxStrain) {
      const decay = Math.exp(-Math.pow((strain - curve.maxStrain) / (curve.maxStrain * 0.3), 2));
      return this._gaussianActivation(strain, curve.peak, curve.width) * decay;
    }
    
    return this._gaussianActivation(strain, curve.peak, curve.width);
  }

  _calculateTissueActivations(effectiveStrain, day) {
    const activations = this._createEmptyActivation();

    if (day < 3) {
      activations.hematoma = 1.0;
      return activations;
    }

    if (day < 7) {
      const hematomaDecay = 1.0 - (day / 7) * 0.7;
      activations.hematoma = hematomaDecay * 0.4;

      if (effectiveStrain > 0.20) {
        activations.fibrous = this._calculateContinuousActivation(effectiveStrain, 
          this.tissueResponseCurves.fibrous);
      } else if (effectiveStrain > 0.08) {
        activations.fibrocartilage = this._calculateContinuousActivation(effectiveStrain,
          this.tissueResponseCurves.fibrocartilage);
        activations.granulation = this._calculateContinuousActivation(effectiveStrain,
          this.tissueResponseCurves.granulation) * 0.5;
      } else {
        activations.granulation = this._calculateContinuousActivation(effectiveStrain,
          this.tissueResponseCurves.granulation);
      }
      return activations;
    }

    const tissueTypes = ['bone', 'osteoid', 'cartilage', 'fibrocartilage', 'fibrous'];
    for (const tissue of tissueTypes) {
      const curve = this.tissueResponseCurves[tissue];
      activations[tissue] = this._calculateContinuousActivation(effectiveStrain, curve);
    }

    const totalActivation = Object.values(activations).reduce((a, b) => a + b, 0);
    if (totalActivation > 0) {
      for (const tissue of tissueTypes) {
        activations[tissue] = activations[tissue] / totalActivation;
      }
    }

    return activations;
  }

  _getDominantTissue(activations) {
    let maxActivation = 0;
    let dominantTissue = 'fibrous';

    for (const [tissue, activation] of Object.entries(activations)) {
      if (activation > maxActivation) {
        maxActivation = activation;
        dominantTissue = tissue;
      }
    }

    return dominantTissue;
  }

  calculateMechanicalField() {
    const callusStiffness = this.calculateCallusStiffness();
    const totalStiffness = this.stiffnessFixation + callusStiffness;
    const isLoading = this.currentDay >= this.loadingStartDay;

    let loadingModifier = 1.0;
    if (this.currentDay < 14) {
      loadingModifier = 0.2 + 0.8 * (this.currentDay / 14);
    }

    const progress = this.getHealingProgress();
    
    let force;
    if (isLoading) {
      const stiffnessFactor = Math.min(1.0, this.stiffnessFixation / 1000);
      force = this.loadingForce * (0.3 + progress * 0.7) * loadingModifier * stiffnessFactor;
    } else {
      force = 20 + progress * 20;
    }

    this.gapStrain = force / totalStiffness;

    this.micromotion = this.gapStrain * this.fractureGap;

    if (this.micromotion > this.dangerMicromotion) {
      const maxForce = this.maxSafeMicromotion * totalStiffness / this.fractureGap;
      force = Math.min(force, maxForce);
      this.gapStrain = force / totalStiffness;
      this.micromotion = this.gapStrain * this.fractureGap;
    }

    let damageFactor = 0;
    if (this.micromotion > this.maxSafeMicromotion) {
      damageFactor = Math.min(1.0, (this.micromotion - this.maxSafeMicromotion) /
        (this.dangerMicromotion - this.maxSafeMicromotion));
    }

    const centerX = this.cols / 2;

    for (let i = 0; i < this.gridSize; i++) {
      for (let j = 0; j < this.cols; j++) {
        const distanceFromCenter = Math.abs(j - centerX) / centerX;
        const distanceFromBone = Math.min(i, this.gridSize - 1 - i) / (this.gridSize / 2);

        let strain = this.gapStrain * (1 - distanceFromCenter * 0.3) * (0.6 + distanceFromBone * 0.4);

        if (this.currentDay < 7) {
          strain = Math.max(strain, 0.10 + Math.random() * 0.08);
        }

        if (damageFactor > 0 && this.currentDay < 21) {
          strain *= (1 + damageFactor * 0.8);
          this.callus[i][j].damage = Math.min(1.0, this.callus[i][j].damage + damageFactor * 0.03);
        }

        if (this.callus[i][j].damage > 0.3) {
          strain *= (1 + this.callus[i][j].damage * 0.5);
        }

        this.strainField[i][j] = strain;
        this.stressField[i][j] = strain * this.callus[i][j].elastic_modulus;
        this.callus[i][j].strain = strain;

        if (this.callus[i][j].damage > 0 && damageFactor === 0) {
          this.callus[i][j].damage = Math.max(0, this.callus[i][j].damage - 0.002);
        }
      }
    }

    return { gapStrain: this.gapStrain, damageFactor, micromotion: this.micromotion };
  }

  updateTissueDifferentiation() {
    for (let i = 0; i < this.gridSize; i++) {
      for (let j = 0; j < this.cols; j++) {
        const cell = this.callus[i][j];
        const strain = this.strainField[i][j];
        const damage = cell.damage;

        const effectiveStrain = strain * (1 + damage * 0.3);

        const activations = this._calculateTissueActivations(effectiveStrain, this.currentDay);

        cell.tissueActivation = activations;

        const dominantTissue = this._getDominantTissue(activations);

        let baseRate = 0.008;
        if (this.currentDay < 7) baseRate = 0.015;
        else if (this.currentDay < 14) baseRate = 0.012;
        
        const damageInhibition = Math.max(0.1, 1 - damage * 1.5);
        const rate = baseRate * damageInhibition;

        const curve = this.tissueResponseCurves[dominantTissue];
        const activationStrength = activations[dominantTissue];

        const micromotionEffect = this.micromotion > this.maxSafeMicromotion ? 0.5 : 1.0;

        const targetStiffness = curve.maxStiffness * activationStrength * micromotionEffect;
        const targetElasticModulus = curve.maxElasticModulus * activationStrength * micromotionEffect;
        const targetDensity = curve.maxDensity * activationStrength;

        cell.stiffness += (targetStiffness - cell.stiffness) * rate;
        cell.elastic_modulus += (targetElasticModulus - cell.elastic_modulus) * rate;
        cell.density += (targetDensity - cell.density) * rate;

        cell.stiffness = Math.max(0.01, Math.min(cell.stiffness, 500));
        cell.elastic_modulus = Math.max(0.001, Math.min(cell.elastic_modulus, 500));
        cell.density = Math.max(0.01, Math.min(cell.density, 1.0));

        if (this.currentDay < 3) {
          cell.tissue = 'hematoma';
        } else if (this.currentDay < 7) {
          if (effectiveStrain > 0.20) {
            cell.tissue = 'fibrous';
          } else if (effectiveStrain > 0.08) {
            cell.tissue = 'fibrocartilage';
          } else {
            cell.tissue = 'granulation';
          }
        } else {
          if (activationStrength > 0.15) {
            cell.tissue = dominantTissue;
          } else {
            if (cell.stiffness < 5) {
              cell.tissue = 'fibrous';
            } else if (cell.stiffness < 40) {
              cell.tissue = effectiveStrain > 0.06 ? 'fibrocartilage' : 'cartilage';
            } else if (cell.stiffness < 180) {
              cell.tissue = 'osteoid';
            } else {
              cell.tissue = 'bone';
            }
          }
        }
      }
    }
  }

  remodeling() {
    if (this.currentDay < 14) return;

    const progress = this.getHealingProgress();

    for (let i = 0; i < this.gridSize; i++) {
      for (let j = 0; j < this.cols; j++) {
        const cell = this.callus[i][j];
        const stress = this.stressField[i][j];
        const strain = this.strainField[i][j];

        const remodelingRate = 0.002 * progress;

        const optimalStrain = 0.002;
        const strainDeviation = Math.abs(strain - optimalStrain);

        if (strainDeviation < 0.005 && stress > 0.1) {
          cell.stiffness = Math.min(cell.stiffness * (1 + remodelingRate), 500);
          cell.elastic_modulus = Math.min(cell.elastic_modulus * (1 + remodelingRate * 1.5), 500);
          cell.density = Math.min(cell.density + remodelingRate * 0.1, 1.0);
          
          if (cell.stiffness > 300 && cell.tissue !== 'bone') {
            cell.tissue = 'bone';
          }
        } else if (strain > 0.03 || stress < 0.01) {
          cell.stiffness = Math.max(cell.stiffness * (1 - remodelingRate * 0.3), 0.1);
          cell.elastic_modulus = Math.max(cell.elastic_modulus * (1 - remodelingRate * 0.3), 0.01);
          cell.density = Math.max(cell.density - remodelingRate * 0.03, 0.1);
        }
      }
    }
  }

  calculateCallusStiffness() {
    let totalStiffness = 0;
    const totalCells = this.gridSize * this.cols;

    for (let i = 0; i < this.gridSize; i++) {
      for (let j = 0; j < this.cols; j++) {
        totalStiffness += this.callus[i][j].stiffness;
      }
    }

    return totalStiffness / totalCells;
  }

  calculateAverageElasticModulus() {
    let totalEm = 0;
    const totalCells = this.gridSize * this.cols;

    for (let i = 0; i < this.gridSize; i++) {
      for (let j = 0; j < this.cols; j++) {
        totalEm += this.callus[i][j].elastic_modulus;
      }
    }

    return totalEm / totalCells;
  }

  getElasticModulusDistribution() {
    const distribution = [];
    for (let i = 0; i < this.gridSize; i++) {
      distribution[i] = [];
      for (let j = 0; j < this.cols; j++) {
        distribution[i][j] = this.callus[i][j].elastic_modulus;
      }
    }
    return distribution;
  }

  getHealingProgress() {
    const maxDay = 84;
    if (this.currentDay <= 0) return 0;
    if (this.currentDay >= maxDay) return 1;

    return 1 - Math.exp(-this.currentDay / 28);
  }

  calculateCallusStrength() {
    const avgEm = this.calculateAverageElasticModulus();
    const avgDensity = this.calculateAverageDensity();
    const stiffness = this.calculateCallusStiffness();
    const boneRatio = this.getBoneRatio() / 100;
    
    const strengthScore = (avgEm / 500) * 0.4 + (avgDensity) * 0.3 + 
                         (stiffness / 500) * 0.2 + boneRatio * 0.1;
    
    return Math.min(1.0, strengthScore);
  }

  calculateAverageDensity() {
    let totalDensity = 0;
    const totalCells = this.gridSize * this.cols;

    for (let i = 0; i < this.gridSize; i++) {
      for (let j = 0; j < this.cols; j++) {
        totalDensity += this.callus[i][j].density;
      }
    }

    return totalDensity / totalCells;
  }

  countTissue(tissueType) {
    let count = 0;
    for (let i = 0; i < this.gridSize; i++) {
      for (let j = 0; j < this.cols; j++) {
        if (this.callus[i][j].tissue === tissueType) {
          count++;
        }
      }
    }
    return count;
  }

  getCartilageRatio() {
    const fibrocartilageCount = this.countTissue('fibrocartilage');
    const cartilageCount = this.countTissue('cartilage') + this.countTissue('osteoid');
    const totalCells = this.gridSize * this.cols;
    return (fibrocartilageCount + cartilageCount) / totalCells * 100;
  }

  getFibrocartilageRatio() {
    return this.countTissue('fibrocartilage') / (this.gridSize * this.cols) * 100;
  }

  getBoneRatio() {
    return this.countTissue('bone') / (this.gridSize * this.cols) * 100;
  }

  getMaxDamage() {
    let maxDamage = 0;
    for (let i = 0; i < this.gridSize; i++) {
      for (let j = 0; j < this.cols; j++) {
        maxDamage = Math.max(maxDamage, this.callus[i][j].damage);
      }
    }
    return maxDamage;
  }

  getMaxMicromotion() {
    return this.micromotion;
  }

  getTissueColor(tissue, density) {
    const alpha = 0.5 + density * 0.5;
    const colors = {
      hematoma: `rgba(139, 0, 0, ${alpha})`,
      granulation: `rgba(255, 99, 71, ${alpha})`,
      fibrous: `rgba(231, 76, 60, ${alpha})`,
      fibrocartilage: `rgba(155, 89, 182, ${alpha})`,
      cartilage: `rgba(243, 156, 18, ${alpha})`,
      osteoid: `rgba(236, 240, 241, ${alpha})`,
      bone: `rgba(149, 165, 166, ${alpha})`
    };
    return colors[tissue] || `rgba(100, 100, 100, ${alpha})`;
  }

  getStressColor(stress) {
    const normalized = Math.min(Math.max(stress / 50, 0), 1);
    const r = Math.floor(255 * normalized);
    const g = Math.floor(200 * (1 - normalized));
    const b = Math.floor(100 * (1 - normalized));
    return `rgba(${r}, ${g}, ${b}, 0.6)`;
  }

  step() {
    this.currentDay += 0.1;
    this.calculateMechanicalField();
    this.updateTissueDifferentiation();
    this.remodeling();
  }

  reset() {
    this.currentDay = 0;
    this.micromotion = 0;
    this.callus = this._initCallus();
    this.stressField = this._initField();
    this.strainField = this._initField();
  }
}

class FractureHealingSimulation {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');

    this.boneWidth = 40;
    this.callusThickness = 30;
    this.speed = 5;
    this.isRunning = false;

    this.core = new MechanoregulationCore({
      gridSize: 20,
      fractureGap: 5,
      stiffnessFixation: 1000,
      loadingStartDay: 7,
      loadingForce: 200
    });

    this.setupEventListeners();
    this.render();
  }

  get gridSize() { return this.core.gridSize; }
  get currentDay() { return this.core.currentDay; }
  get micromotion() { return this.core.micromotion; }
  get stiffnessFixation() { return this.core.stiffnessFixation; }
  get loadingStartDay() { return this.core.loadingStartDay; }
  get loadingForce() { return this.core.loadingForce; }
  get callus() { return this.core.callus; }
  get stressField() { return this.core.stressField; }
  get strainField() { return this.core.strainField; }
  get maxSafeMicromotion() { return this.core.maxSafeMicromotion; }

  set stiffnessFixation(val) { this.core.stiffnessFixation = val; }
  set loadingStartDay(val) { this.core.loadingStartDay = val; }
  set loadingForce(val) { this.core.loadingForce = val; }

  setupEventListeners() {
    document.getElementById('startBtn').addEventListener('click', () => this.start());
    document.getElementById('pauseBtn').addEventListener('click', () => this.pause());
    document.getElementById('resetBtn').addEventListener('click', () => this.reset());

    document.getElementById('speedSlider').addEventListener('input', (e) => {
      this.speed = parseInt(e.target.value);
      document.getElementById('speedValue').textContent = `${this.speed}x`;
    });

    document.getElementById('stiffnessSlider').addEventListener('input', (e) => {
      this.core.stiffnessFixation = parseInt(e.target.value);
      document.getElementById('stiffnessValue').textContent = `${this.core.stiffnessFixation} N/mm`;
    });

    document.getElementById('loadingDaySlider').addEventListener('input', (e) => {
      this.core.loadingStartDay = parseInt(e.target.value);
      document.getElementById('loadingDayValue').textContent = `第 ${this.core.loadingStartDay} 天`;
    });

    document.getElementById('loadingForceSlider').addEventListener('input', (e) => {
      this.core.loadingForce = parseInt(e.target.value);
      document.getElementById('loadingForceValue').textContent = `${this.core.loadingForce} N`;
    });

    document.getElementById('saveParamsBtn').addEventListener('click', () => this.saveParameters());
    document.getElementById('saveSnapshotBtn').addEventListener('click', () => this.saveSnapshot());
    document.getElementById('loadSnapshotBtn').addEventListener('click', () => this.loadSnapshots());
  }

  start() {
    if (!this.isRunning) {
      this.isRunning = true;
      this.animate();
    }
  }

  pause() {
    this.isRunning = false;
  }

  reset() {
    this.isRunning = false;
    this.core.reset();
    this.updateDisplay();
    this.render();
  }

  animate() {
    if (!this.isRunning) return;

    for (let i = 0; i < this.speed; i++) {
      this.core.step();
    }

    this.updateDisplay();
    this.render();

    if (this.core.currentDay < 84) {
      requestAnimationFrame(() => this.animate());
    } else {
      this.isRunning = false;
    }
  }

  updateDisplay() {
    document.getElementById('dayValue').textContent = `${Math.floor(this.core.currentDay)} 天`;
    document.getElementById('micromotionValue').textContent = `${this.core.micromotion.toFixed(3)} mm`;
    document.getElementById('progressValue').textContent = `${(this.core.getHealingProgress() * 100).toFixed(1)}%`;
    
    const cartilage = this.core.getCartilageRatio();
    const fibro = this.core.getFibrocartilageRatio();
    const bone = this.core.getBoneRatio();
    const avgEm = this.core.calculateAverageElasticModulus();
    const strength = this.core.calculateCallusStrength();
    
    document.getElementById('cartilageValue').textContent = `${cartilage.toFixed(1)}%`;
    document.getElementById('fibroValue').textContent = `${fibro.toFixed(1)}%`;
    document.getElementById('boneValue').textContent = `${bone.toFixed(1)}%`;
    document.getElementById('avgEmValue').textContent = `${avgEm.toFixed(2)} MPa`;
    document.getElementById('strengthValue').textContent = `${(strength * 100).toFixed(1)}%`;
  }

  render() {
    const ctx = this.ctx;
    const canvas = this.canvas;
    
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;

    ctx.fillStyle = '#f5f5f5';
    ctx.fillRect(centerX - this.boneWidth - 50, centerY - 30, this.boneWidth + 50, 60);
    ctx.fillRect(centerX + this.fractureGap, centerY - 30, this.boneWidth + 50, 60);

    ctx.fillStyle = '#ecf0f1';
    ctx.fillRect(centerX - this.boneWidth - 50, centerY - 25, this.boneWidth + 50, 50);
    ctx.fillRect(centerX + this.fractureGap, centerY - 25, this.boneWidth + 50, 50);

    const showStress = document.getElementById('stressToggle')?.checked;
    
    if (showStress) {
      this.renderStressField(ctx, centerX, centerY);
    } else {
      this.renderTissueDistribution(ctx, centerX, centerY);
    }

    ctx.strokeStyle = '#333';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(centerX, centerY - 40);
    ctx.lineTo(centerX, centerY + 40);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#333';
    ctx.font = '12px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('骨折间隙', centerX, centerY + 55);
  }

  renderTissueDistribution(ctx, centerX, centerY) {
    const cellWidth = (this.boneWidth * 2 + this.fractureGap) / this.cols;
    const cellHeight = this.callusThickness / this.gridSize;

    for (let i = 0; i < this.gridSize; i++) {
      for (let j = 0; j < this.cols; j++) {
        const cell = this.callus[i][j];
        const x = centerX - this.boneWidth - 50 + j * cellWidth;
        const y = centerY - this.callusThickness / 2 + i * cellHeight;

        ctx.fillStyle = this.core.getTissueColor(cell.tissue, cell.density);
        ctx.fillRect(x, y, cellWidth - 1, cellHeight - 1);
      }
    }
  }

  renderStressField(ctx, centerX, centerY) {
    const cellWidth = (this.boneWidth * 2 + this.fractureGap) / this.cols;
    const cellHeight = this.callusThickness / this.gridSize;

    for (let i = 0; i < this.gridSize; i++) {
      for (let j = 0; j < this.cols; j++) {
        const stress = this.stressField[i][j];
        const x = centerX - this.boneWidth - 50 + j * cellWidth;
        const y = centerY - this.callusThickness / 2 + i * cellHeight;

        ctx.fillStyle = this.core.getStressColor(stress);
        ctx.fillRect(x, y, cellWidth - 1, cellHeight - 1);
      }
    }
  }

  async saveParameters() {
    const params = {
      stiffness_fixation: this.core.stiffnessFixation,
      loading_start_day: this.core.loadingStartDay,
      loading_force: this.core.loadingForce,
      created_at: new Date().toISOString()
    };

    try {
      const response = await fetch('/api/parameters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });
      const result = await response.json();
      alert(`参数已保存 (ID: ${result.id})`);
    } catch (error) {
      alert('保存参数失败: ' + error.message);
    }
  }

  async saveSnapshot() {
    const snapshot = {
      day: Math.floor(this.core.currentDay),
      callus_data: this.callus,
      stress_data: this.stressField,
      strain_data: this.strainField,
      elastic_modulus_distribution: this.core.getElasticModulusDistribution(),
      micromotion: this.core.micromotion,
      average_elastic_modulus: this.core.calculateAverageElasticModulus(),
      callus_stiffness: this.core.calculateCallusStiffness(),
      callus_strength: this.core.calculateCallusStrength(),
      created_at: new Date().toISOString()
    };

    try {
      const response = await fetch('/api/snapshots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snapshot)
      });
      const result = await response.json();
      alert(`快照已保存 (ID: ${result.id})`);
    } catch (error) {
      alert('保存快照失败: ' + error.message);
    }
  }

  async loadSnapshots() {
    try {
      const response = await fetch('/api/snapshots');
      const snapshots = await response.json();
      
      if (snapshots.length === 0) {
        alert('没有保存的快照');
        return;
      }

      const snapshotList = snapshots.map(s => 
        `ID: ${s.id}, 天数: ${s.day}, 微动: ${s.micromotion?.toFixed(3) || 'N/A'} mm, 平均弹性模量: ${s.average_elastic_modulus?.toFixed(2) || 'N/A'} MPa`
      ).join('\n');
      
      alert(`保存的快照:\n${snapshotList}`);
    } catch (error) {
      alert('加载快照失败: ' + error.message);
    }
  }
}

let simulation;

document.addEventListener('DOMContentLoaded', () => {
  const canvas = document.getElementById('simulationCanvas');
  simulation = new FractureHealingSimulation(canvas);
});
