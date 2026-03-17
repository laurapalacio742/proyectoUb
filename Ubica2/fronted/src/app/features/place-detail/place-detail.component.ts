import { CommonModule } from '@angular/common';
import { Component, inject, signal, OnInit } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { finalize } from 'rxjs'; 

import { EventItem } from '../../core/models/api.models';
import { AnalyticsService } from '../../core/services/analytics.service';
import { EventsService } from '../../core/services/events.service';
import { FavoritesService } from '../../core/services/favorites.service';
import { PlacesService } from '../../core/services/places.service';
import { ReportsService } from '../../core/services/reports.service';
import { AuthStoreService } from '../../core/services/auth-store.service';

@Component({
  selector: 'app-place-detail',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule], // Quitamos RouterLink si no hay botones con enlace en el HTML
  templateUrl: './place-detail.component.html',
  styleUrl: './place-detail.component.scss',
})
export class PlaceDetailComponent implements OnInit {
  // --- Inyecciones ---
  private readonly route = inject(ActivatedRoute);
  private readonly fb = inject(FormBuilder);
  private readonly placesService = inject(PlacesService);
  private readonly eventsService = inject(EventsService);
  private readonly favoritesService = inject(FavoritesService);
  private readonly reportsService = inject(ReportsService);
  private readonly analyticsService = inject(AnalyticsService);
  readonly authStore = inject(AuthStoreService);

  // --- Signals (Estado) ---
  readonly place = signal<any>(null);
  readonly events = signal<EventItem[]>([]);
  readonly loading = signal<boolean>(false);
  readonly error = signal<string | null>(null);
  readonly info = signal<string | null>(null);

  // --- Formularios ---
  readonly reportForm = this.fb.nonNullable.group({
    reason: ['WRONG_INFO', Validators.required],
    details: [''],
  });

  ngOnInit(): void {
    const placeId = this.route.snapshot.paramMap.get('id');
    if (placeId) {
      this.loadData(placeId);
    } else {
      this.error.set('No se encontró el identificador del lugar.');
    }
  }

  /**
   * Carga principal de datos del lugar y sus eventos
   */
  private loadData(placeId: string): void {
    this.loading.set(true);

    // 1. Obtener detalles del lugar
    this.placesService.getById(placeId)
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (res: any) => this.handlePlaceResponse(res, placeId),
        error: () => this.error.set('Error al conectar con el servidor.')
      });

    // 2. Obtener eventos relacionados
    this.eventsService.listByPlace(placeId).subscribe({
      next: (r) => this.events.set(r.items),
      error: () => this.events.set([])
    });
  }

  /**
   * Procesa la respuesta de la API y aplica parches de datos locales
   */private handlePlaceResponse(res: any, placeId: string): void {
    // 1. INYECCIÓN DE IMÁGENES MANUAL (Si no vienen de la API)
    if (!res.images || res.images.length === 0) {
      if (res.name?.toLowerCase().includes('cocora')) {
        res.images = [{ url: 'assets/valle_del_cocora_.jpg' }];
      } else if (res.name?.toLowerCase().includes('filandia')) {
        res.images = [{ url: 'assets/MIRADOR.jpg' }];
      } else if (res.name?.toLowerCase().includes('café')) {
        res.images = [{ url: 'assets/ParqueDelCafe.jpg' }];
      } else {
        // Imagen por defecto si no es ninguno de los anteriores
        res.images = [{ url: 'assets/placeholder.png' }]; 
      }
    }

    // 2. PARCHE DE TEXTOS PARA COCORA
    if (res.name?.toLowerCase().includes('cocora')) {
      res.description = 'Hogar de las palmas de cera más altas del mundo...';
      res.addressLine = 'Vía al Valle del Cocora, Km 11';
      res.contacts = [{ contactType: 'WhatsApp', value: '+57 300 000 0000' }];
    }

    // ... (resto del código de horarios que ya tenías)
    this.place.set(res);
  }
  /**
   * Utilidad para limpiar el formato de hora (ISO a HH:mm)
   */
  private cleanTime(timeStr: string): string {
    if (!timeStr) return '--:--';
    return timeStr.includes('T') 
      ? timeStr.split('T')[1].substring(0, 5) 
      : timeStr.substring(0, 5);
  }

  /**
   * Genera horarios por defecto para lugares sin datos
   */
  private getDefaultHours() {
    return [1, 2, 3, 4, 5, 6, 7].map(d => ({
      weekday: d,
      openTime: '06:00',
      closeTime: '18:00',
      isClosed: false
    }));
  }

  // --- Acciones de Usuario ---

  addFavorite(): void {
    const current = this.place();
    if (!current) return;

    this.favoritesService.add(current.id).subscribe({
      next: () => this.showToast('Agregado a favoritos'),
      error: () => this.error.set('No se pudo guardar en favoritos.')
    });
  }

  reportPlace(): void {
    const current = this.place();
    if (!current) return;

    this.reportsService.create({
      targetType: 'PLACE',
      placeId: current.id,
      reason: this.reportForm.value.reason as any,
      details: this.reportForm.value.details
    }).subscribe(() => {
      this.showToast('Reporte enviado correctamente');
      this.reportForm.reset();
    });
  }

  reportEvent(eventId: string): void {
    this.reportsService.create({ targetType: 'EVENT', eventId, reason: 'WRONG_INFO' })
      .subscribe(() => this.showToast('Evento reportado'));
  }

  trackContactClick(): void {
    const current = this.place();
    if (current) {
      this.analyticsService.create({ eventType: 'CONTACT_CLICK', placeId: current.id }).subscribe();
    }
  }

  private showToast(message: string): void {
    this.info.set(message);
    setTimeout(() => this.info.set(null), 3000);
  }

  deleteEvent(eventId: string): void {
    if (confirm('¿Estás seguro de que quieres eliminar este evento?')) {
      this.eventsService.remove(eventId).subscribe({
        next: () => {
          this.showToast('Evento eliminado exitosamente');
          const placeId = this.route.snapshot.paramMap.get('id');
          if (placeId) this.loadData(placeId); // Recargar la lista
        },
        error: (err) => this.error.set(err?.error?.message ?? 'Error al eliminar el evento.')
      });
    }
  }
}