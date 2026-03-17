import { CommonModule } from '@angular/common';
import { Component, inject, signal, CUSTOM_ELEMENTS_SCHEMA, AfterViewInit, OnDestroy } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink, Router } from '@angular/router'; 
import { finalize } from 'rxjs/operators';

import { City } from '../../core/models/api.models'; // Quitamos Place de aquí si da problemas
import { AnalyticsService } from '../../core/services/analytics.service';
import { AuthStoreService } from '../../core/services/auth-store.service';
import { CatalogsService } from '../../core/services/catalogs.service';
import { FavoritesService } from '../../core/services/favorites.service';
import { PlacesService } from '../../core/services/places.service';

import { register } from 'swiper/element/bundle';
import * as L from 'leaflet';
import 'leaflet-routing-machine';

// Fixing Leaflet default icon paths in Angular
const iconRetinaUrl = 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png';
const iconUrl = 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png';
const shadowUrl = 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png';
const iconDefault = L.icon({
  iconRetinaUrl,
  iconUrl,
  shadowUrl,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  tooltipAnchor: [16, -28],
  shadowSize: [41, 41]
});
L.Marker.prototype.options.icon = iconDefault;

register();

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss',
})
export class HomeComponent implements AfterViewInit, OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly catalogsService = inject(CatalogsService);
  private readonly placesService = inject(PlacesService);
  private readonly favoritesService = inject(FavoritesService);
  private readonly analyticsService = inject(AnalyticsService);
  readonly authStore = inject(AuthStoreService);

  readonly cities = signal<City[]>([]);
  readonly placeTypes = signal<Array<{ id: string; name: string }>>([]);
  
  // CAMBIO CLAVE: Usamos any[] para que la terminal no de error con .images
  readonly places = signal<any[]>([]); 
  
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly favoriteIds = signal<Set<string>>(new Set());

  // Propiedades del Mapa
  private map: L.Map | undefined;
  private routingControl: L.Routing.Control | undefined;
  userLocation: L.LatLng | null = null;
  private userMarker: L.Marker | undefined;
  private watchPositionId: number | undefined;
  private markers: L.Marker[] = [];

  readonly form = this.fb.nonNullable.group({
    search: '',
    cityId: '',
    placeTypeId: '',
    priceLevel: '',
    openNow: false,
    pageSize: 12,
  });

  constructor() {
    this.loadCatalogs();
    // Initialize with fallback data immediately for instant UI
    this.applyFallback(); 
    this.loadPlaces();
    if (this.authStore.isAuthenticated()) {
      this.loadFavorites();
    }
  }

  onFilter(): void {
    this.loadPlaces();
  }

  ngAfterViewInit(): void {
    this.initMapWithUserLocation();
  }

  private initMapWithUserLocation(): void {
    // Slight delay to ensure DOM is fully ready and container has dimensions
    setTimeout(() => {
      const defaultLat = 4.5338;
      const defaultLng = -75.6811;
      this.initMap(defaultLat, defaultLng);

      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (position) => {
            this.userLocation = L.latLng(position.coords.latitude, position.coords.longitude);
            if (this.map) {
              this.map.setView(this.userLocation, 14);
              if (this.userMarker) {
                this.userMarker.setLatLng(this.userLocation);
                this.userMarker.bindPopup('Tu ubicación actual').openPopup();
              }
            }
            this.trackUserLocation();
            this.updateMapMarkers();
            // Critical for ensuring the map tiles cover the whole container
            setTimeout(() => this.map?.invalidateSize(), 100);
          },
          () => console.warn('User denied geolocation, staying on default.'),
          { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
        );
      }
    }, 500);
  }

  private trackUserLocation(): void {
    if (navigator.geolocation) {
      this.watchPositionId = navigator.geolocation.watchPosition(
        (position) => {
          const newLat = position.coords.latitude;
          const newLng = position.coords.longitude;
          this.userLocation = L.latLng(newLat, newLng);

          if (this.userMarker) {
            this.userMarker.setLatLng(this.userLocation);
          }

          // Si hay una ruta activa, la actualizamos dinámicamente
          if (this.routingControl) {
            const waypoints = this.routingControl.getWaypoints();
             if (waypoints.length > 1 && waypoints[1].latLng) {
                 this.routingControl.setWaypoints([
                    this.userLocation,
                    waypoints[1].latLng
                 ]);
             }
          }
        },
        (error) => console.warn('Error tracking position', error),
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 5000 }
      );
    }
  }

  private initMap(lat: number, lng: number): void {
    const mapContainer = document.getElementById('map');
    if (!mapContainer) return;

    this.map = L.map('map', {
      center: [lat, lng],
      zoom: 14,
      zoomControl: false // Lo quitamos temporalmente para agregarlo bien posicionado
    });
    
    // Controles de zoom abajo a la derecha
    L.control.zoom({ position: 'bottomright' }).addTo(this.map);

    // Use standard, highly reliable OpenStreetMap tiles to avoid "white map"
    const tileUrl = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

    L.tileLayer(tileUrl, {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(this.map);

    // Botón personalizado para centrar en ubicación actual
    this.addLocationControl();

    // Add user marker
    const userIcon = L.divIcon({
      className: 'user-marker-dot',
      html: '<div style="background-color: #00ffcc; width: 16px; height: 16px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 0 10px #00ffcc;"></div>',
      iconSize: [16, 16],
      iconAnchor: [8, 8],
      popupAnchor: [0, -8]
    });

    this.userMarker = L.marker([lat, lng], { icon: userIcon })
      .addTo(this.map)
      .bindPopup('Tu ubicación actual')
      .openPopup();

    this.updateMapMarkers();
    setTimeout(() => this.map?.invalidateSize(), 200);
  }


  private addLocationControl(): void {
    if (!this.map) return;
    const LocationControl = L.Control.extend({
      options: { position: 'bottomright' },
      onAdd: () => {
        const btn = L.DomUtil.create('button', 'leaflet-bar leaflet-control leaflet-control-custom');
        btn.innerHTML = '📍';
        btn.style.backgroundColor = 'white';
        btn.style.width = '30px';
        btn.style.height = '30px';
        btn.style.cursor = 'pointer';
        btn.style.fontSize = '18px';
        btn.title = 'Centrar en mi ubicación exacta';
        
        btn.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.centerOnUser();
        };
        return btn;
      }
    });
    this.map.addControl(new LocationControl());
  }

  private centerOnUser(): void {
    if (this.userLocation && this.map) {
      this.map.flyTo(this.userLocation, 16, { animate: true, duration: 1.5 });
    } else {
      // Fuerza una nueva lectura exacta
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
             this.userLocation = L.latLng(pos.coords.latitude, pos.coords.longitude);
             if (this.userMarker) {
                 this.userMarker.setLatLng(this.userLocation);
             }
             this.map?.flyTo(this.userLocation, 16, { animate: true });
          },
          () => console.warn('No se pudo obtener la ubicación'),
          { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
        );
      }
    }
  }

  private updateMapMarkers(): void {
    if (!this.map) return;

    // Clear existing markers
    this.markers.forEach(marker => this.map!.removeLayer(marker));
    this.markers = [];

    const currentPlaces = this.places();
    
    // Create a feature group to easily calculate bounds for zoom later
    const markersGroup = L.featureGroup();

    // Randomize some coordinates around user location if places don't have them
    // just for demonstration, since actual API might or might not return lat/lng
    currentPlaces.forEach((place, index) => {
      let lat = place.latitude;
      let lng = place.longitude;

      if (!lat || !lng) {
        if (this.userLocation) {
          // Offset muy leve (aprox 50-100 metros) en lugar de kilómetros si no hay coords precisas
          const latOffset = (Math.random() - 0.5) * 0.001;
          const lngOffset = (Math.random() - 0.5) * 0.001;
          lat = this.userLocation.lat + latOffset;
          lng = this.userLocation.lng + lngOffset;
        } else {
          lat = 4.5338 + (Math.random() - 0.5) * 0.001;
          lng = -75.6811 + (Math.random() - 0.5) * 0.001;
        }
      }

      const pName = place.name.toLowerCase();
      const pType = place.placeType?.name?.toLowerCase() || '';
      
      let iconEmoji = '🌟';
      let borderColor = '#bc13fe'; // Default Neon Purple

      if (pType.includes('restaurante') || pName.includes('restaurante') || pName.includes('comida') || pName.includes('café') || pName.includes('cafe')) {
         iconEmoji = '🍽️';
         borderColor = '#00ffcc'; // Neon Cyan
      } else if (pType.includes('discoteca') || pType.includes('bar') || pName.includes('club') || pName.includes('disco') || pName.includes('nightclub')) {
         iconEmoji = '🍸';
         borderColor = '#ff0055'; // Neon Pink
      }

      const customIcon = L.divIcon({
        className: 'custom-logo-marker',
        html: `
          <div class="logo-marker-container" style="width:40px; height:40px; position:relative; border-radius:50%; border:2px solid ${borderColor}; box-shadow:0 0 10px ${borderColor}; background:#000;">
            <img src="${place.images?.[0]?.url || 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=100&q=80'}" style="width:100%; height:100%; border-radius:50%; object-fit:cover;">
            <div style="position: absolute; bottom: -8px; right: -8px; background: #000; border-radius: 50%; padding: 2px; border: 1px solid ${borderColor}; font-size: 14px; line-height: 1; box-shadow: 0 0 5px ${borderColor};">${iconEmoji}</div>
          </div>
        `,
        iconSize: [40, 40],
        iconAnchor: [20, 20],
        popupAnchor: [0, -20]
      });

      const marker = L.marker([lat, lng], { icon: customIcon });
      
      const isFav = this.favoriteIds().has(place.id) ? 'is-fav' : '';
      let isInteractive = true;
      
      let distanceText = '';
      if (this.userLocation) {
         const distMeters = this.userLocation.distanceTo(L.latLng(lat, lng));
         if (distMeters < 1000) {
            distanceText = `<span style="color:${borderColor}; font-weight:bold;">${Math.round(distMeters)} m</span>`;
         } else {
            distanceText = `<span style="color:${borderColor}; font-weight:bold;">${(distMeters / 1000).toFixed(1)} km</span>`;
         }
      }

      // Nombre del lugar siempre visible en el mapa (tooltip permanente)
      marker.bindTooltip(place.name, {
         permanent: true,
         direction: 'top',
         offset: [0, -25],
         className: isInteractive ? 'map-label-tooltip interactive-label' : 'map-label-tooltip'
      });

      if (isInteractive) {
        const placeImg = place.images?.[0]?.url || `https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=600&q=80`;
        const categoryLabel = place.placeType?.name || 'Destacado';
        
        let distLabel = '';
        if (this.userLocation) {
           const distMeters = this.userLocation.distanceTo(L.latLng(lat, lng));
           distLabel = distMeters < 1000 
             ? `A ${Math.round(distMeters)} m de ti` 
             : `A ${(distMeters / 1000).toFixed(1)} km de ti`;
        }

        const popupContent = `
          <div class="leaflet-popup-content-inner premium-popup">
            <img src="${placeImg}" class="popup-img" alt="${place.name}">
            <div class="popup-info-padding">
              <span class="popup-category">${categoryLabel}</span>
              <b>${place.name}</b>
              <div class="popup-distance">📍 ${distLabel}</div>
              <div class="popup-actions">
                <button id="btn-route-${place.id}" class="btn-popup-route">
                  🚗 Ruta
                </button>
                <button id="btn-favmap-${place.id}" class="btn-popup-fav ${isFav}">
                   <span class="heart-icon">❤</span>
                </button>
              </div>
            </div>
          </div>
        `;

        marker.bindPopup(popupContent, {
          maxWidth: 250,
          minWidth: 250,
        });
        
        marker.on('popupopen', () => {
          const btnRoute = document.getElementById(`btn-route-${place.id}`);
          if (btnRoute) btnRoute.onclick = () => this.routeTo(lat, lng);
          
          const btnFav = document.getElementById(`btn-favmap-${place.id}`);
          if (btnFav) {
            btnFav.onclick = () => {
              this.toggleFavorite(place.id);
              btnFav.classList.toggle('is-fav');
            };
          }
        });
      } else {
        marker.options.interactive = false;
      }

      markersGroup.addLayer(marker);
      this.markers.push(marker);
    });
    
    markersGroup.addTo(this.map);
    
    // Automatically zoom and pan to fit all markers
    if (this.markers.length > 0) {
        this.map.fitBounds(markersGroup.getBounds(), { padding: [50, 50] });
    }
  }

  private routeTo(destLat: number, destLng: number): void {
    if (!this.map || !this.userLocation) return;

    if (this.routingControl) {
      this.map.removeControl(this.routingControl);
    }

    this.routingControl = L.Routing.control({
      waypoints: [
        this.userLocation,
        L.latLng(destLat, destLng)
      ],
      language: 'es',
      routeWhileDragging: false,
      showAlternatives: false,
      fitSelectedRoutes: true,
      lineOptions: {
        styles: [{ color: '#bc13fe', opacity: 0.9, weight: 6, className: 'neon-route' }],
        extendToWaypoints: true,
        missingRouteTolerance: 0
      },
      altLineOptions: {
        styles: [{ color: '#ff0055', opacity: 0.4, weight: 4 }],
        extendToWaypoints: true,
        missingRouteTolerance: 0
      },
      addWaypoints: false, // Prevent user from adding new waypoints
      createMarker: () => null // Hide extra markers created by the routing machine
    } as any).addTo(this.map);
  }

  goToDetail(placeId: string): void {
    if (placeId) {
      this.router.navigate(['/places', placeId]);
    }
  }

  toggleFavorite(placeId: string): void {
    if (!this.authStore.isAuthenticated()) {
      this.error.set('Debes iniciar sesión para gestionar favoritos.');
      return;
    }

    const favorites = new Set(this.favoriteIds());
    const isFavorite = favorites.has(placeId);

    const request$ = isFavorite
      ? this.favoritesService.remove(placeId)
      : this.favoritesService.add(placeId);

    request$.subscribe({
      next: () => {
        if (isFavorite) {
          favorites.delete(placeId);
          this.analyticsService.create({ eventType: 'FAVORITE_REMOVE', placeId }).subscribe();
        } else {
          favorites.add(placeId);
          this.analyticsService.create({ eventType: 'FAVORITE_ADD', placeId }).subscribe();
        }
        this.favoriteIds.set(favorites);
      },
      error: (err) => this.error.set(err?.error?.message ?? 'No fue posible actualizar favoritos.'),
    });
  }

  private loadCatalogs(): void {
    this.catalogsService.getCities().subscribe((cities) => this.cities.set(cities));
    this.catalogsService.getPlaceTypes().subscribe((types) => this.placeTypes.set(types));
  }

  private loadPlaces(): void {
    this.loading.set(true); // Ensure loading state is set
    this.placesService.list(this.form.getRawValue())
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (response) => {
          // Si el backend tiene datos, los cargamos pero TAMBIÉN llamamos a Overpass
          // para que siempre se vea "lleno" como pidió el usuario
          if (response && response.items && response.items.length > 0) {
            this.places.set(response.items);
          }
          this.loadFallbackInteractivePlaces(true); // Force background loading
        },
        error: (err) => {
          console.error('Backend failed, loading Overpass fallback', err);
          this.loadFallbackInteractivePlaces();
        }
      });
  }

  // Helper para obtener imágenes diversas de alta calidad según categoría
  private getDiverseImage(category: string, id: number): string {
    const pools: Record<string, string[]> = {
      'food': ['photo-1504674900247-0877df9cc836', 'photo-1552566629-f8c70aae2d83', 'photo-1544148103-077af90d0741', 'photo-1517248135467-4c7edcad34c4'],
      'coffee': ['photo-1495474472287-4d71bcdd2085', 'photo-1509042239035-18b4a9747d91', 'photo-1554118811-1e0d58224f24', 'photo-1442512595331-e89e73853f31'],
      'night': ['photo-1514362545818-831c40882ef1', 'photo-1566417713940-fe7c737a9ef2', 'photo-1470337455620-3ef49625cb39', 'photo-1533174072545-7a4b6ad7a6c3'],
      'nature': ['photo-1441974231531-1519e3002f58', 'photo-1500382017449-458dc60c2d3a', 'photo-1464817739971-ce8697a8281a', 'photo-1470071459604-3b5ec3a7fe05'],
      'culture': ['photo-1508333759530-9b43c682f155', 'photo-14820623232bb-7692b9555541', 'photo-1518998053527-df1df23b45c0', 'photo-1545569341-9eb8b30979d9'],
      'shopping': ['photo-1519452635182-ad62724afcca', 'photo-1441986300914-85ba5a85f6ca', 'photo-1530263631339-cca75b5830d6', 'photo-1567401893414-76b7b1e5a7a5'],
      'default': ['photo-1486406146926-c627a92ad1ab', 'photo-1470770841072-f978cf4d019e', 'photo-1449156059433-ef2039649170']
    };

    const categoryPool = pools[category] || pools['default'];
    const photoId = categoryPool[id % categoryPool.length];
    return `https://images.unsplash.com/${photoId}?auto=format&fit=crop&w=1200&q=80`;
  }

  // Si no hay datos (backend caído o sin test data), llamamos a Overpass para poblar restaurantes y bares de verdad
  private loadFallbackInteractivePlaces(append: boolean = false): void {
    const lat = this.userLocation?.lat || 4.5338;
    const lng = this.userLocation?.lng || -75.6811;
    const radius = 20000; // 20km for massive discovery (covers whole city and surroundings)

    // Armenia specific query: nodes, ways and relations with hundreds of results
    const query = `
      [out:json][timeout:35];
      (
        node["amenity"~"restaurant|bar|nightclub|cafe|ice_cream|food_court|pub|fast_food|bakery"]["name"](around:${radius},${lat},${lng});
        node["tourism"~"hotel|museum|viewpoint|attraction|information|gallery|hostel"]["name"](around:${radius},${lat},${lng});
        node["shop"~"mall|supermarket|department_store|clothes|electronics"]["name"](around:${radius},${lat},${lng});
        node["leisure"~"park|playground|garden|pitch|sports_centre|stadium"]["name"](around:${radius},${lat},${lng});
        node["historic"~"monument|memorial|ruins"]["name"](around:${radius},${lat},${lng});
        
        way["amenity"~"restaurant|bar|nightclub|cafe|food_court|pub|fast_food|bakery"]["name"](around:${radius},${lat},${lng});
        way["tourism"~"hotel|museum|viewpoint|attraction|gallery"]["name"](around:${radius},${lat},${lng});
        way["shop"~"mall|supermarket|department_store"]["name"](around:${radius},${lat},${lng});
        way["leisure"~"park|playground|garden|pitch|sports_centre|stadium"]["name"](around:${radius},${lat},${lng});
      );
      out center 400;
    `;

    fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: 'data=' + encodeURIComponent(query),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    })
    .then(res => res.json())
    .then(data => {
       if (!data.elements || data.elements.length === 0) return;

       const overpassPlaces = data.elements.map((el: any) => {
          const tags = el.tags;
          const plat = el.lat || (el.center ? el.center.lat : null);
          const plon = el.lon || (el.center ? el.center.lon : null);

          if (!plat || !plon) return null;

          let categoryLabel = 'Lugar Destacado';
          let catKey = 'default';
          
          if (tags.amenity === 'restaurant' || tags.amenity === 'food_court' || tags.amenity === 'fast_food') {
            categoryLabel = 'Restaurante / Comida';
            catKey = 'food';
          } else if (tags.amenity === 'cafe' || tags.amenity === 'bakery' || tags.amenity === 'ice_cream') {
            categoryLabel = 'Café y Pastelería';
            catKey = 'coffee';
          } else if (tags.amenity === 'bar' || tags.amenity === 'nightclub' || tags.amenity === 'pub') {
            categoryLabel = 'Vida Nocturna';
            catKey = 'night';
          } else if (tags.tourism === 'museum' || tags.tourism === 'gallery' || tags.historic) {
            categoryLabel = 'Cultura e Historia';
            catKey = 'culture';
          } else if (tags.tourism === 'viewpoint' || tags.tourism === 'attraction' || tags.tourism === 'viewpoint') {
            categoryLabel = 'Turismo / Vistas';
            catKey = 'culture';
          } else if (tags.shop === 'mall' || tags.shop === 'supermarket' || tags.shop === 'department_store') {
            categoryLabel = 'Compras / Mall';
            catKey = 'shopping';
          } else if (tags.leisure === 'park' || tags.leisure === 'garden' || tags.leisure === 'playground') {
            categoryLabel = 'Parque y Naturaleza';
            catKey = 'nature';
          } else if (tags.leisure === 'sports_centre' || tags.leisure === 'stadium' || tags.leisure === 'pitch') {
            categoryLabel = 'Deporte y Recreación';
            catKey = 'nature';
          } else if (tags.tourism === 'hotel' || tags.tourism === 'hostel') {
            categoryLabel = 'Alojamiento';
            catKey = 'default';
          }
          
          const imgUrl = this.getDiverseImage(catKey, el.id);
          
          return {
            id: 'api-' + el.id,
            name: tags.name,
            latitude: plat,
            longitude: plon,
            description: `${categoryLabel} de gran interés en Armenia. Ubicado en ${tags['addr:street'] || 'la zona urbana'}.`,
            placeType: { name: categoryLabel },
            images: [{ url: imgUrl }]
          };
       }).filter((p: any) => p !== null);
       
       if (append) {
         this.places.set([...this.places(), ...overpassPlaces]);
       } else {
         this.places.set(overpassPlaces);
       }

       this.initSwiper();
       this.updateMapMarkers();
       this.map?.invalidateSize();
    })
    .catch(e => {
       console.error('Background Overpass API failed', e);
    })
    .finally(() => {
       this.loading.set(false);
    });
  }

  private applyFallback(): void {
    const baseLat = 4.5338;
    const baseLng = -75.6811;
    
    this.places.set([
      {
         id: 'local-1', name: 'Gourmet Neon Restaurant', latitude: baseLat + 0.002, longitude: baseLng + 0.002,
         description: 'Experiencia culinaria de lujo con ambiente neón sofisticado.',
         placeType: { name: 'Restaurante' },
         images: [{ url: 'place-1.png' }]
      },
      {
         id: 'local-2', name: 'Aroma Moderno Café', latitude: baseLat - 0.003, longitude: baseLng - 0.001,
         description: 'El mejor café de especialidad en un entorno minimalista y acogedor.',
         placeType: { name: 'Café' },
         images: [{ url: 'place-2.png' }]
      },
      {
         id: 'local-3', name: 'Iron Pulse Boutique Gym', latitude: baseLat + 0.005, longitude: baseLng - 0.004,
         description: 'Entrena con estilo en nuestro gimnasio de alta tecnología con iluminación neón.',
         placeType: { name: 'Gimnasio' },
         images: [{ url: 'place-3.png' }]
      },
      {
         id: 'local-4', name: 'Burger Pixel Central', latitude: baseLat + 0.008, longitude: baseLng + 0.005,
         description: 'Hamburguesas premium en el corazón de la ciudad.',
         placeType: { name: 'Restaurante' },
         images: [{ url: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=1200&q=80' }]
      }
    ]);
    this.initSwiper();
    this.updateMapMarkers();
  }

  private initSwiper(): void {
    setTimeout(() => {
      const swiperEl = document.querySelector('swiper-container');
      if (swiperEl) {
        const params = {
          autoplay: { delay: 3000, disableOnInteraction: false },
          loop: true,
          injectStyles: [
            `.swiper-button-next, .swiper-button-prev { display: none; }`,
            `.swiper-pagination-bullet-active { background: #bc13fe; }`
          ],
        };
        Object.assign(swiperEl, params);
        (swiperEl as any).initialize();
      }
    }, 300);
  }

  private loadFavorites(): void {
    this.favoritesService.list().subscribe({
      next: (favorites) => this.favoriteIds.set(new Set(favorites.map((item) => item.placeId))),
    });
  }

  ngOnDestroy(): void {
    if (this.watchPositionId !== undefined && navigator.geolocation) {
      navigator.geolocation.clearWatch(this.watchPositionId);
    }
    if (this.map) {
      this.map.remove();
    }
  }
  
}

