import {defineConfig,loadEnv} from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({mode})=>{
 const envDir='../..';
 const env=loadEnv(mode,envDir,['FEATUREFLOW_API_ORIGIN']);
 return {envDir,plugins:[react()],server:{host:'127.0.0.1',proxy:{'/api':{target:process.env.FEATUREFLOW_API_ORIGIN || env.FEATUREFLOW_API_ORIGIN || 'http://127.0.0.1:8787'}}}};
});
