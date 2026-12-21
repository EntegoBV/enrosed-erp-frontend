import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Icon } from '../../shared/icon';
import { CompanyReport, CustomerSource } from '../../core/api/company-research-api';

/** Result links are sourced. Optional manual searches are clearly separated and only leave the ERP on click. */
@Component({
  selector: 'app-company-online',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    @let data = report();
    @let profile = data.analysis?.profile;
    <section>
      <header>
        <span class="symbol"><app-icon name="globe" [size]="18"/></span>
        <h4>Online aanwezigheid</h4>
        @if (links().length) { <span class="count">{{ links().length }}</span> }
      </header>
      @if (data.identityConflict) { <p class="note">Gezocht op de handelsnaam. De koppeling met de btw-houder is nog onzeker.</p> }
      @if (profile?.online; as fact) {
        <p>{{ fact.text }} <a class="source" [href]="fact.url" target="_blank" rel="noopener noreferrer">{{ fact.source }} ↗</a></p>
      }
      @for (link of links(); track link.url) {
        <a class="channel" [href]="link.url" rel="noopener noreferrer" target="_blank">
          <span class="mark" [attr.data-channel]="link.label">{{ short(link.label) }}</span>
          <span class="grow"><b>{{ link.label }}</b><small>{{ link.source }}</small></span><span class="arrow">↗</span>
        </a>
      } @empty {
        <p class="no-link">{{ pending() ? 'Bedrijfswebsite, webshop en sociale profielen opzoeken…' :
          !profile ? data.aiState === 'OFF' ? 'Webonderzoek staat uit.' :
          data.aiState === 'UNAVAILABLE' ? 'De webzoekdienst was niet bereikbaar.' :
          data.aiState === 'SKIPPED' ? 'Vul de bedrijfsnaam en het land aan voor een gerichte zoekopdracht.' :
          'Dit rapport bevat nog geen onderzoek naar online kanalen. Kies Uitbreiden met AI.' :
          profile.searched ? 'Geen eigen website, webshop of zakelijk profiel met voldoende zekerheid gevonden.' :
          'De zoekopdracht naar online kanalen bleef onvolledig.' }}</p>
      }
      @if (detail()) {
        @if (profile && !pending()) {
          <dl>
            @for (row of categories(); track row.label) {
              <div><dt>{{ row.label }}</dt><dd [class.confirmed]="row.found">{{ row.found || 'Geen zekere match' }}</dd></div>
            }
          </dl>
          <p class="note">Een ontbrekende match zegt niets over het bestaan van een kanaal. Bereik en volgers zijn niet geschat.</p>
        }
        @if (profile?.dossier?.directory; as register) {
          <a class="channel directory" [href]="register.url" target="_blank" rel="noopener noreferrer">
            <span class="mark"><app-icon name="bank" [size]="16"/></span>
            <span class="grow"><b>{{ register.label }}</b><small>Zelf controleren in het lokale register</small></span><span class="arrow">↗</span>
          </a>
        }
        @if (searches().length) {
          <h5>Zelf verder zoeken</h5>
          <p class="note">Opent een nieuwe zoekopdracht buiten ENROSED. Deze links zijn geen bronbevestiging.</p>
          <div class="searches">
            @for (search of searches(); track search.label) {
              <a [href]="search.url" target="_blank" rel="noopener noreferrer">{{ search.label }} ↗</a>
            }
          </div>
        }
      } @else {
        <button type="button" class="more" (click)="more.emit()">Online kanalen bekijken <app-icon name="chevron-right" [size]="14"/></button>
      }
    </section>
  `,
  styles: `
    :host { min-width: 0; }
    section { border-radius: 17px; background: var(--surface); padding: 16px; border: 1px solid var(--line); box-shadow: 0 3px 8px #2c192007; }
    header, .channel, .searches, .more, dl div { display: flex; align-items: center; gap: 10px; }
    .symbol, .mark { width: 33px; height: 33px; border-radius: 10px; display: grid; place-items: center; flex: none;
      color: var(--rose-dark); background: var(--rose-soft); font-weight: 720; font-size: 13px; }
    .count { margin-left: auto; font-size: 12px; color: var(--ok); background: var(--ok-soft); padding: 3px 7px; border-radius: 8px; }
    h4, h5 { margin: 0; font-size: 15px; font-weight: 720; }
    h5 { font-size: 14px; margin-top: 16px; }
    p { margin: 11px 0 0; line-height: 1.5; font-size: 14px; overflow-wrap: anywhere; }
    .note, .no-link, small, dt { color: var(--ink-2); font-size: 12.5px; }
    .source, .searches a { font-size: 12px; text-underline-offset: 3px; color: var(--rose-dark); }
    .channel { color: var(--ink); text-decoration: none; padding-block: 10px; border-bottom: 1px solid var(--line); min-height: 52px; }
    .channel:hover .grow b { text-decoration: underline; }
    .grow { display: grid; min-width: 0; flex: 1; font-size: 13.5px; overflow-wrap: anywhere; }
    .arrow { color: var(--rose-dark); }
    .mark[data-channel='Website'], .mark[data-channel='Webshop'] { background: var(--ok-soft); color: var(--ok); }
    .mark[data-channel='LinkedIn'], .mark[data-channel='Facebook'] { background: #e6f0fe; color: #1558a3; }
    .mark[data-channel='Instagram'] { background: #ffe3ed; color: #992256; }
    .more { margin-top: 12px; border: 0; background: transparent; padding: 4px 0; cursor: pointer; color: var(--rose-dark); font-size: 13px; font-weight: 650; }
    .searches { flex-wrap: wrap; margin-top: 12px; gap: 7px; }
    .searches a { background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; padding: 10px; font-weight: 620; text-decoration: none; }
    dl { margin: 16px 0 0; }
    dl div { justify-content: space-between; padding: 8px 0; border-top: 1px solid var(--line); font-size: 13px; }
    dd { margin: 0; text-align: right; color: var(--ink-2); }
    .confirmed { font-weight: 660; color: var(--ok); }
  `,
})
export class CompanyOnline {
  readonly report = input.required<CompanyReport>();
  readonly detail = input(false);
  readonly pending = input(false);
  readonly country = input('');
  readonly more = output<void>();
  readonly supplemental = input<CustomerSource[]>([]);
  readonly links = computed(() => {
    const links = [...(this.report().analysis?.profile?.links ?? [])];
    for (const {scope, source, url} of this.supplemental()) {
      if (['WEBSITE', 'SHOP', 'SOCIAL'].includes(scope) && !links.some(l => l.url === url))
        links.push({label: scope === 'WEBSITE' ? 'Website' : scope === 'SHOP' ? 'Webshop' : 'Sociaal profiel', source: source + ' · handmatig', url});
    }
    return links;
  });
  readonly categories = computed(() => [
    { label: 'Bedrijfswebsite', found: this.links().some(l => l.label === 'Website') ? 'Gevonden' : '' },
    { label: 'Webshop', found: this.links().some(l => l.label === 'Webshop') ? 'Gevonden' : '' },
    { label: 'Sociale kanalen', found: this.links().filter(l => ['Instagram','Facebook','LinkedIn','YouTube','TikTok','X','Pinterest','Sociaal profiel'].includes(l.label)).map(l => l.label).join(', ') },
  ]);
  short(label: string) { return ({ Website: 'W', Webshop: 'S', Instagram: 'IG', Facebook: 'f', LinkedIn: 'in', YouTube: 'YT' } as Record<string, string>)[label] || label.slice(0, 2); }
  readonly searches = computed(() => {
    const {company, vat} = this.report();
    const search = (label: string, query: string) => ({label, url: 'https://www.google.com/search?q=' + encodeURIComponent(query)});
    const name = '"' + company + '" ' + this.country();
    const links = company && !/[@<>\r\n]/.test(company) && company.length <= 110 ? [
      search('Bedrijfsnaam', name), search('Webshop', name + ' shop'),
      search('Instagram', name + ' site:instagram.com'), search('Facebook', name + ' site:facebook.com'),
      search('LinkedIn', name + ' site:linkedin.com/company'),
    ] : [];
    if (vat.status === 'VALID' && vat.number && !vat.fromMessage && !vat.countryMismatch) {
      links.push(search('Btw-nummer', vat.number.startsWith('IT') ? '"' + vat.number.slice(2) + '" ateco' : '"' + vat.number + '"'));
    }
    return links;
  });
}
