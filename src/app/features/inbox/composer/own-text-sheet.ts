import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { AiApi } from '../data/ai-api';

export interface DraftEdit {
  original: string;
  operation: 'translate' | 'improve';
  suggested: string;
}

@Component({
  selector: 'app-mail-own-text',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!current()) { <p role="alert">Het concept is gewijzigd. Open de schrijfhulp opnieuw.</p> }
    @if (!validLength()) { <p role="alert">Gebruik 1 tot 6.000 tekens per bewerking.</p> }
    @if (proposal(); as result) {
      <div class="copy" aria-live="polite">
        <b>Voorstel · {{ languageLabel() }}</b>
        <p>{{ result }}</p>
        <details><summary>Mijn oorspronkelijke tekst</summary><p>{{ draft().original }}</p></details>
      </div>
      <small>Controleer namen, bedragen en afspraken. Je kunt je eigen tekst terugzetten.</small>
      <div class="buttons">
        <button type="button" class="mu-btn" (click)="proposal.set('')">Terug</button>
        <button type="button" class="mu-btn mu-btn--accent" [disabled]="!current()"
                (click)="apply.emit({ text: result, language: target() })">Mijn tekst vervangen</button>
      </div>
    } @else {
      <label>Taal
        <select [disabled]="loading()" [value]="target()" (change)="target.set($any($event.target).value)">
          @if (editing()) { <option value="SAME" [selected]="target() === 'SAME'">Zelfde taal</option> }
          @for (language of languages(); track language.id) {
            <option [value]="language.id" [selected]="target() === language.id">{{ language.label }}</option>
          }
        </select>
      </label>
      @if (editing()) {
        <label>Schrijfstijl
          <select [disabled]="loading()" [value]="style()" (change)="style.set($any($event.target).value)">
            <option value="IMPROVE">Helder en correct</option><option value="SHORTER">Korter</option>
            <option value="FORMAL">Formeler</option><option value="FRIENDLY">Vriendelijker</option>
          </select>
        </label>
        <small>Kies een andere taal om de tekst tegelijk te verbeteren en te vertalen.</small>
      }
      <div class="copy"><b>Mijn tekst</b><p>{{ draft().original }}</p></div>
      <small>Alleen deze tekst en je taal- en stijlkeuze gaan naar de AI-dienst. Geen bijlagen of eerdere mails.</small>
      @if (error()) { <p class="warning" role="alert">{{ error() }}</p> }
      <div class="buttons">
        <button type="button" class="mu-btn mu-btn--accent" [disabled]="loading() || !current() || !validLength()" (click)="preview()">
          {{ loading() ? 'Voorstel maken…' : editing() ? 'Verbeterde tekst bekijken' : 'Vertaling bekijken' }}
        </button>
      </div>
    }
  `,
  styles: [`
    :host { display:grid;gap:14px;min-width:0;color:var(--em-c-ink);padding:4px 16px 16px;font:14px/1.45 var(--em-font) }
    label { display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:600 }
    select { font:inherit;font-weight:500;max-width:70%;color:var(--em-c-accent-deep);background:var(--em-c-surface);border:1px solid var(--em-c-hairline);
      padding:5px 9px;min-height:42px;border-radius:10px }
    small { color:var(--em-c-muted);font-size:13px }
    /* A fixed foot: the button stays in sight on a low screen (ai-ontwerp F8, the folded Duo sideways). */
    .buttons { position:sticky;z-index:1;bottom:0;display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;
      margin:0 -16px -16px;padding:12px 16px 16px;background:var(--em-c-surface);border-top:1px solid var(--em-c-hairline) }
    .buttons button { min-height:42px;white-space:normal;height:auto;padding:8px 14px }
    .copy { background:var(--em-c-ground);padding:14px;border-radius:13px;overflow:auto;max-height:34dvh }
    p { margin:6px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text }
    details { margin-top:12px } summary { color:var(--em-c-accent-deep);cursor:pointer }
    .warning { color:var(--em-c-accent-deep) }
  `],
})
export class OwnTextSheet {
  readonly draft = input.required<DraftEdit>();
  readonly languages = input.required<readonly { id:string; label:string }[]>();
  readonly current = input.required<boolean>();
  readonly apply = output<{ text: string; language: string }>();
  private readonly api = inject(AiApi);
  readonly editing = computed(() => this.draft().operation === 'improve');
  readonly validLength = computed(() => !!this.draft().original.trim() && this.draft().original.trim().length <= 6000);
  readonly target = signal('en');
  readonly languageLabel = computed(() => this.languages().find(lang => lang.id === this.target())?.label ?? 'Zelfde taal');
  readonly style = signal('IMPROVE');
  readonly loading = signal(false);
  readonly proposal = signal('');
  readonly error = signal('');
  ngOnInit(): void {
    this.target.set(this.editing() ? 'SAME' : this.draft().suggested);
  }
  async preview(): Promise<void> {
    if (!this.current() || !this.validLength() || this.loading()) return;
    this.loading.set(true);
    this.error.set('');
    try {
      const result = await this.api.ownText(this.draft().original.trim(),this.target(),this.editing() ? this.style() : null);
      if (result.truncated || !result.text?.trim() || result.text.length > 100000) throw Error();
      if (this.current()) this.proposal.set(result.text);
    } catch {
      this.error.set('Geen volledig voorstel ontvangen. Je oorspronkelijke tekst blijft bewaard.');
    } finally { this.loading.set(false); }
  }
}
