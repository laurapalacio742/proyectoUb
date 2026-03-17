import { CommonModule } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { City, EventItem } from '../../core/models/api.models';
import { CatalogsService } from '../../core/services/catalogs.service';
import { EventsService } from '../../core/services/events.service';
import { AuthStoreService } from '../../core/services/auth-store.service';

@Component({
  selector: 'app-agenda',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
  templateUrl: './agenda.component.html',
  styleUrl: './agenda.component.scss',
})
export class AgendaComponent {
  private readonly fb = inject(FormBuilder);
  private readonly eventsService = inject(EventsService);
  private readonly catalogsService = inject(CatalogsService);
  readonly authStore = inject(AuthStoreService);

  readonly cities = signal<City[]>([]);
  readonly events = signal<EventItem[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    cityId: '',
    weekday: '',
    date: '',
    pageSize: 20,
  });

  constructor() {
    this.catalogsService.getCities().subscribe((cities) => this.cities.set(cities));
    this.loadAgenda();
  }

  onFilter(): void {
    this.loadAgenda();
  }

  private loadAgenda(): void {
    this.loading.set(true);
    this.error.set(null);

    this.eventsService.listAgenda(this.form.getRawValue()).subscribe({
      next: (response) => {
        this.events.set(response.items);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(err?.error?.message ?? 'No se pudo cargar la agenda.');
        this.loading.set(false);
      },
    });
  }

  deleteEvent(eventId: string, event: Event): void {
    event.stopPropagation();
    event.preventDefault();
    if (confirm('¿Estás seguro de que quieres eliminar este evento?')) {
      this.eventsService.remove(eventId).subscribe({
        next: () => {
          this.loadAgenda(); // Recargar la lista
        },
        error: (err) => {
          this.error.set(err?.error?.message ?? 'Error al eliminar el evento.');
        }
      });
    }
  }
}
