const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const db = new sqlite3.Database('./data.db');

function initDatabase() {
  db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS parameters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fixation_stiffness REAL NOT NULL,
      loading_start_day REAL NOT NULL,
      loading_force REAL NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      day INTEGER NOT NULL,
      parameter_id INTEGER,
      callus_data TEXT NOT NULL,
      stress_data TEXT NOT NULL,
      strain_data TEXT,
      elastic_modulus_distribution TEXT,
      micromotion REAL,
      average_elastic_modulus REAL,
      callus_stiffness REAL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (parameter_id) REFERENCES parameters(id)
    )`, (err) => {
      if (err) {
        console.log('创建表时出错，尝试添加新列...');
        const newColumns = [
          { name: 'strain_data', type: 'TEXT' },
          { name: 'elastic_modulus_distribution', type: 'TEXT' },
          { name: 'micromotion', type: 'REAL' },
          { name: 'average_elastic_modulus', type: 'REAL' },
          { name: 'callus_stiffness', type: 'REAL' }
        ];
        
        newColumns.forEach(col => {
          db.run(`ALTER TABLE snapshots ADD COLUMN ${col.name} ${col.type}`, (alterErr) => {
            if (alterErr && !alterErr.message.includes('duplicate column name')) {
              console.log(`添加列 ${col.name} 失败:`, alterErr.message);
            }
          });
        });
      }
    });
  });
}

initDatabase();

app.post('/api/parameters', (req, res) => {
  const { fixation_stiffness, loading_start_day, loading_force } = req.body;
  
  if (fixation_stiffness == null || loading_start_day == null || loading_force == null) {
    return res.status(400).json({ error: '缺少必要参数' });
  }

  db.run(
    'INSERT INTO parameters (fixation_stiffness, loading_start_day, loading_force) VALUES (?, ?, ?)',
    [fixation_stiffness, loading_start_day, loading_force],
    function(err) {
      if (err) {
        return res.status(500).json({ error: '保存参数失败' });
      }
      res.json({ id: this.lastID, message: '参数已保存' });
    }
  );
});

app.get('/api/parameters', (req, res) => {
  db.all('SELECT * FROM parameters ORDER BY created_at DESC LIMIT 10', [], (err, rows) => {
    if (err) {
      return res.status(500).json({ error: '查询参数失败' });
    }
    res.json(rows);
  });
});

app.post('/api/snapshots', (req, res) => {
  const { 
    day, 
    parameter_id, 
    callus_data, 
    stress_data,
    strain_data,
    elastic_modulus_distribution,
    micromotion,
    average_elastic_modulus,
    callus_stiffness
  } = req.body;
  
  if (day == null || !callus_data || !stress_data) {
    return res.status(400).json({ error: '缺少必要参数' });
  }

  db.run(
    `INSERT INTO snapshots (
      day, parameter_id, callus_data, stress_data, 
      strain_data, elastic_modulus_distribution, 
      micromotion, average_elastic_modulus, callus_stiffness
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      day, 
      parameter_id || null, 
      JSON.stringify(callus_data), 
      JSON.stringify(stress_data),
      strain_data ? JSON.stringify(strain_data) : null,
      elastic_modulus_distribution ? JSON.stringify(elastic_modulus_distribution) : null,
      micromotion || null,
      average_elastic_modulus || null,
      callus_stiffness || null
    ],
    function(err) {
      if (err) {
        return res.status(500).json({ error: '保存快照失败', detail: err.message });
      }
      res.json({ id: this.lastID, message: '快照已保存' });
    }
  );
});

app.get('/api/snapshots', (req, res) => {
  db.all('SELECT * FROM snapshots ORDER BY day DESC LIMIT 50', [], (err, rows) => {
    if (err) {
      return res.status(500).json({ error: '查询快照失败' });
    }
    const result = rows.map(row => {
      const data = {
        ...row,
        callus_data: JSON.parse(row.callus_data),
        stress_data: JSON.parse(row.stress_data)
      };
      if (row.strain_data) data.strain_data = JSON.parse(row.strain_data);
      if (row.elastic_modulus_distribution) data.elastic_modulus_distribution = JSON.parse(row.elastic_modulus_distribution);
      return data;
    });
    res.json(result);
  });
});

app.get('/api/snapshots/:id', (req, res) => {
  const { id } = req.params;
  db.get('SELECT * FROM snapshots WHERE id = ?', [id], (err, row) => {
    if (err) {
      return res.status(500).json({ error: '查询快照失败' });
    }
    if (!row) {
      return res.status(404).json({ error: '快照不存在' });
    }
    const data = {
      ...row,
      callus_data: JSON.parse(row.callus_data),
      stress_data: JSON.parse(row.stress_data)
    };
    if (row.strain_data) data.strain_data = JSON.parse(row.strain_data);
    if (row.elastic_modulus_distribution) data.elastic_modulus_distribution = JSON.parse(row.elastic_modulus_distribution);
    res.json(data);
  });
});

app.delete('/api/snapshots/:id', (req, res) => {
  const { id } = req.params;
  db.run('DELETE FROM snapshots WHERE id = ?', [id], function(err) {
    if (err) {
      return res.status(500).json({ error: '删除快照失败' });
    }
    if (this.changes === 0) {
      return res.status(404).json({ error: '快照不存在' });
    }
    res.json({ message: '快照已删除' });
  });
});

app.listen(PORT, () => {
  console.log(`服务器运行在 http://localhost:${PORT}`);
});
