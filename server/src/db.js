// Tiny JSON-file database. Good for one business with dozens of screens and
// hundreds of videos. Writes are atomic (write temp file, then rename).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class DB {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'db.json');
    this.data = { videos: [], playlists: [], screens: [], secret: null };
    if (fs.existsSync(this.file)) {
      this.data = Object.assign(this.data, JSON.parse(fs.readFileSync(this.file, 'utf8')));
    }
    if (!this.data.secret) {
      this.data.secret = crypto.randomBytes(32).toString('hex');
      this.save();
    }
  }

  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  get videos() { return this.data.videos; }
  get playlists() { return this.data.playlists; }
  get screens() { return this.data.screens; }
  get secret() { return this.data.secret; }
}

module.exports = DB;
