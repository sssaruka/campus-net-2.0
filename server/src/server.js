import { app } from './app.js';
import { config } from './config.js';

app.listen(config.port, '127.0.0.1', () =>
  console.log(`campus-net-api listening on 127.0.0.1:${config.port}`));
