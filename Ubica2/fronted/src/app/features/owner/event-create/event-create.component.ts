import { CommonModule } from '@angular/common';
import { Component, inject, signal, AfterViewInit, OnDestroy } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { CatalogsService } from '../../../core/services/catalogs.service';
import { EventsService } from '../../../core/services/events.service';
import { PlacesService } from '../../../core/services/places.service';
import * as L from 'leaflet';

@Component({
  selector: 'app-event-create',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './event-create.component.html',
  styleUrl: './event-create.component.scss',
})
export class EventCreateComponent implements AfterViewInit, OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly eventsService = inject(EventsService);
  private readonly placesService = inject(PlacesService);
  private readonly catalogsService = inject(CatalogsService);

  readonly places = signal<Array<{ id: string; name: string }>>([]);
  readonly categories = signal<Array<{ id: string; name: string }>>([]);
  readonly error = signal<string | null>(null);
  readonly info = signal<string | null>(null);
  readonly loading = signal<boolean>(false);

  private map: L.Map | undefined;
  private marker: L.Marker | undefined;

  readonly form = this.fb.nonNullable.group({
    placeId: ['', Validators.required],
    categoryId: [''],
    title: ['', [Validators.required, Validators.minLength(3)]],
    description: [''],
    dressCode: [''],
    minAge: [''],
    currency: ['COP'],
    priceFrom: [''],
    priceTo: [''],
    startTime: ['', Validators.required],
    endTime: [''],
    status: ['ACTIVE'],
    recurrenceWeekday: [''],
    specialDate: [''],
    latitude: [''],
    longitude: [''],
  });

  constructor() {
    this.placesService.list({ pageSize: 100 }).subscribe((response) => this.places.set(response.items));
    this.catalogsService.getEventCategories().subscribe((items) => this.categories.set(items));
  }

  ngAfterViewInit(): void {
    setTimeout(() => {
      this.initMap();
    }, 100);
  }

  private initMap(): void {
    const mapContainer = document.getElementById('event-map');
    if (!mapContainer) return;

    // Default to a central location (e.g. Armenia, Quindío)
    this.map = L.map('event-map').setView([4.5338, -75.6811], 13);

    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const tileUrl = prefersDark 
      ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png' 
      : 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';

    L.tileLayer(tileUrl, {
      attribution: '&copy; OpenStreetMap | &copy; CARTO',
      maxZoom: 19
    }).addTo(this.map);

    const customIcon = L.divIcon({
      className: 'custom-event-marker',
      html: `<div style="width: 30px; height: 30px; background: #bc13fe; border-radius: 50%; border: 3px solid #fff; box-shadow: 0 0 15px #bc13fe;"></div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15]
    });

    this.map.on('click', (e: L.LeafletMouseEvent) => {
      const lat = e.latlng.lat;
      const lng = e.latlng.lng;

      if (this.marker) {
        this.marker.setLatLng(e.latlng);
      } else {
        this.marker = L.marker([lat, lng], { icon: customIcon }).addTo(this.map!);
      }

      this.form.patchValue({
        latitude: lat.toFixed(6),
        longitude: lng.toFixed(6)
      });
    });
  }

  ngOnDestroy(): void {
    if (this.map) {
      this.map.remove();
    }
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    // 2. ACTIVAMOS EL LOADING
    this.loading.set(true); 
    this.error.set(null);
    this.info.set(null);

    const values = this.form.getRawValue();
    const payload: any = {
      placeId: values.placeId,
      categoryId: values.categoryId || undefined,
      title: values.title,
      description: values.description || undefined,
      dressCode: values.dressCode || undefined,
      minAge: values.minAge ? Number(values.minAge) : undefined,
      currency: values.currency || 'COP',
      priceFrom: values.priceFrom ? Number(values.priceFrom) : undefined,
      priceTo: values.priceTo ? Number(values.priceTo) : undefined,
      startTime: values.startTime,
      endTime: values.endTime || undefined,
      status: values.status,
      latitude: values.latitude ? Number(values.latitude) : undefined,
      longitude: values.longitude ? Number(values.longitude) : undefined,
    };

    if (values.recurrenceWeekday !== '') {
      payload.recurrence = { weekday: Number(values.recurrenceWeekday) };
    }

    if (values.specialDate) {
      payload.specialDates = [
        {
          eventDate: values.specialDate,
          dateType: 'OCCURRENCE',
        },
      ];
    }

    this.eventsService.create(payload).subscribe({
      next: (event) => {
        this.loading.set(false);
        this.info.set(`Evento creado: ${event.title}`);
        this.form.reset();
        if (this.marker && this.map) {
          this.map.removeLayer(this.marker);
          this.marker = undefined;
        }
      },
      error: (err) => {
        // 4. DESACTIVAMOS SI HAY ERROR
        this.loading.set(false);
        this.error.set(err?.error?.message ?? 'No fue posible crear el evento.');
      },
    });
  }
}