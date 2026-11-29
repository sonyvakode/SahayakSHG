import cottonToteBagsImg from '../assets/images/product_cotton_tote_bags_1795955030093.jpg';
import embroideredCushionsImg from '../assets/images/product_embroidered_cushions_1795955029164.jpg';
import jutePouchesImg from '../assets/images/product_jute_pouches_1795955029072.jpg';
import cottonApronsImg from '../assets/images/product_cotton_aprons_1795955028752.jpg';
import tableRunnersImg from '../assets/images/product_table_runners_1795955029604.jpg';
import laptopSleevesImg from '../assets/images/product_laptop_sleeves_1795955029779.jpg';

export const PRODUCT_IMAGE_OPTIONS: Array<{ key: string; label: string; src: string }> = [
  { key: 'cotton_tote_bags', label: 'Cotton Tote Bags', src: cottonToteBagsImg },
  { key: 'embroidered_cushions', label: 'Block-Printed Cushion Covers', src: embroideredCushionsImg },
  { key: 'jute_pouches', label: 'Jute Gift Pouches', src: jutePouchesImg },
  { key: 'cotton_aprons', label: 'Handwoven Cotton Aprons', src: cottonApronsImg },
  { key: 'table_runners', label: 'Cotton Table Runners', src: tableRunnersImg },
  { key: 'laptop_sleeves', label: 'Quilted Laptop Sleeves', src: laptopSleevesImg },
];

const PRODUCT_IMAGE_MAP: Record<string, string> = {
  cotton_tote_bags: cottonToteBagsImg,
  embroidered_cushions: embroideredCushionsImg,
  jute_pouches: jutePouchesImg,
  cotton_aprons: cottonApronsImg,
  table_runners: tableRunnersImg,
  laptop_sleeves: laptopSleevesImg,
};

export function resolveProductImage(imageKey?: string | null): string {
  if (imageKey && PRODUCT_IMAGE_MAP[imageKey]) {
    return PRODUCT_IMAGE_MAP[imageKey];
  }
  return cottonToteBagsImg;
}
