import { additionalImportIcons } from './importBrandAssets';
const local = new Set(['bitwarden','chrome','dashlane','firefox','lastpass','safari_macos','onepassword','arc','avast','avira','blackberry_keeper','brave','edge','enpass','gnome_seahorse','kaspersky','keeper','opera','passbolt','protonpass','vivaldi','zoho_vault']);
export function getImportLogo(id:string) {
  const brand = id.startsWith('onepassword')?'onepassword':id.startsWith('avast_')?'avast':id;
  return local.has(brand)?`/brands/import/${brand}.svg`:additionalImportIcons[brand] || '';
}
