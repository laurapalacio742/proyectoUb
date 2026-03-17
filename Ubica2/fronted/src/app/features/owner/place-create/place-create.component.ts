import { CommonModule } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { CatalogsService } from '../../../core/services/catalogs.service';
import { PlacesService } from '../../../core/services/places.service';

@Component({
  selector: 'app-place-create',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './place-create.component.html',
  styleUrl: './place-create.component.scss',
})
export class PlaceCreateComponent {
  private readonly fb = inject(FormBuilder);
  private readonly catalogsService = inject(CatalogsService);
  private readonly placesService = inject(PlacesService);

  readonly cities = signal<Array<{ id: string; name: string }>>([]);
  readonly placeTypes = signal<Array<{ id: string; name: string }>>([]);
  readonly error = signal<string | null>(null);
  readonly info = signal<string | null>(null);
  readonly loading = signal<boolean>(false); // <--- AGREGADO: Esto soluciona el error de compilación

  readonly form = this.fb.nonNullable.group({
    cityId: ['', Validators.required],
    placeTypeId: ['', Validators.required],
    name: ['', [Validators.required, Validators.minLength(3)]],
    description: [''],
    addressLine: [''],
    neighborhood: [''],
    latitude: [''],
    longitude: [''],
    priceLevel: [''],
    status: ['DRAFT'],
    contactValue: [''],
    contactType: ['PHONE'],
  });

  constructor() {
    this.catalogsService.getCities().subscribe((items) => this.cities.set(items));
    this.catalogsService.getPlaceTypes().subscribe((items) => this.placeTypes.set(items));
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    // Activamos el estado de carga
    this.loading.set(true);
    this.error.set(null);
    this.info.set(null);

    const values = this.form.getRawValue();

    const payload: any = {
      cityId: values.cityId,
      placeTypeId: values.placeTypeId,
      name: values.name,
      description: values.description || undefined,
      addressLine: values.addressLine || undefined,
      neighborhood: values.neighborhood || undefined,
      latitude: values.latitude ? Number(values.latitude) : undefined,
      longitude: values.longitude ? Number(values.longitude) : undefined,
      priceLevel: values.priceLevel ? Number(values.priceLevel) : undefined,
      status: values.status,
    };

    if (values.contactValue) {
      payload.contacts = [
        {
          contactType: values.contactType,
          value: values.contactValue,
          isPrimary: true,
        },
      ];
    }

    this.placesService.create(payload).subscribe({
      next: (place) => {
        this.loading.set(false); // Desactivamos al terminar
        this.info.set(`Lugar creado: ${place.name}`);
        this.form.reset({ status: 'DRAFT', contactType: 'PHONE' });
      },
      error: (err) => {
        this.loading.set(false); // Desactivamos si hay error
        this.error.set(err?.error?.message ?? 'No fue posible crear el lugar.');
      },
    });
  }
}