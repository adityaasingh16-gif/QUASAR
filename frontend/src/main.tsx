import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { CampusCatalogProvider } from './data/campusCatalog';
import { CampusConditionsProvider } from './data/campusConditions';
import './index.css';

createRoot(document.getElementById('root')!).render(<CampusCatalogProvider><CampusConditionsProvider><App /></CampusConditionsProvider></CampusCatalogProvider>);
