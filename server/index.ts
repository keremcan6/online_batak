import { createBatakServer } from './app';

const PORT = Number(process.env.PORT) || 3001;
const { http } = createBatakServer();
http.listen(PORT, () => {
  console.log(`Batak sunucusu :${PORT} portunda çalışıyor`);
});
