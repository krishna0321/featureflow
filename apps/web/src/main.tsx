import React, { Suspense, lazy, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ArrowUpRight, RadioTower } from 'lucide-react';
import {Docs, Landing, NotFound, Privacy, PublicDemo } from './public';
import './style.css';
const AuthPage = lazy(() => import('./auth'));
const Workspace = lazy(() => import('./workspace'));
const client = new QueryClient({defaultOptions:{queries:{retry:false,staleTime:10_000}}});
function Shell(){
 const { pathname }=useLocation();
 useEffect(()=>{window.scrollTo(0,0);document.title=(pathname==='/'?'FeatureFlow · Control features. Release with confidence.':pathname.startsWith('/app')?'Workspace':'FeatureFlow · '+(pathname.slice(1).split('/')[0]||'Home'));},[pathname]);
 const isWorkspace=pathname.startsWith('/app');
 return <><a className="skip" href="#main">Skip to content</a>{!isWorkspace&&<header className="top"><div className="wrap top-inner"><Link className="brand" to="/"><img src="/featureflow.svg" alt="" />FeatureFlow<span className="brand-dot">.</span></Link><nav aria-label="Main navigation" className="top-links"><Link to="/demo">Playground</Link><Link to="/docs">Docs</Link><Link to="/login">Sign in</Link><Link to="/app" className="btn btn-dark top-cta">Workspace <ArrowUpRight size={15}/></Link></nav></div></header>}<Suspense fallback={<main id="main" tabIndex={-1} className="wrap loading" role="status">Loading workspace…</main>}><Routes><Route path="/" element={<Landing/>}/><Route path="/demo" element={<PublicDemo/>}/><Route path="/docs" element={<Docs/>}/><Route path="/privacy" element={<Privacy/>}/><Route path="/login" element={<AuthPage mode="login"/>}/><Route path="/register" element={<AuthPage mode="register"/>}/><Route path="/reset" element={<AuthPage mode="reset"/>}/><Route path="/reset-password" element={<AuthPage mode="reset"/>}/><Route path="/app/*" element={<Workspace/>}/><Route path="*" element={<NotFound/>}/></Routes></Suspense>{!isWorkspace&&<footer className="site-footer"><div className="wrap footer-inner"><span><RadioTower size={16}/> FeatureFlow <span className="muted">/ A project by Krishna Pathak</span></span><nav aria-label="Footer"><Link to="/privacy">Privacy</Link> <Link to="/docs">Documentation</Link></nav></div></footer>}</>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><QueryClientProvider client={client}><BrowserRouter><Shell/></BrowserRouter></QueryClientProvider></React.StrictMode>);
