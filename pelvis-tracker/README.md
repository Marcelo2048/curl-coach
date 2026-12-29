# Tracker de pelvis 2D

Web estática (sin backend): cámara lateral, MediaPipe Pose Landmarker, conteo de ciclos adelante/atrás de la cadera.
El video se procesa en el navegador y no se guarda ni se sube.

## Probar en la laptop
La cámara necesita `localhost` o `https` (abrir el archivo con doble clic no funciona).

    cd pelvis-tracker
    python3 -m http.server 8000      # en Windows: py -m http.server 8000

Abrir http://localhost:8000. La primera carga necesita internet (MediaPipe y el modelo).

## Publicar en GitHub Pages
1. En github.com, abrir el repo `curl-coach` (desde la laptop).
2. **Add file → Upload files**, arrastrar la carpeta `pelvis-tracker` completa y **Commit changes**.
3. Esperar 1-2 minutos y abrir `https://marcelo2048.github.io/curl-coach/pelvis-tracker/`.

Si Pages no estuviera activo: Settings → Pages → Deploy from a branch → `main` / root.

## Uso
1. Cámara fija, a tu lado derecho, a la altura de la cadera y con todo el cuerpo en cuadro.
2. **Activar cámara**, y **Calibrar**: 5 s para acomodarte, 3 s quieto en la postura objetivo y luego 10 s moviéndote normal.
3. **Reiniciar** borra el conteo (mantiene la calibración).

Sin calibrar también cuenta, con un umbral fijo (10 % del tronco) y sin evaluar postura.
Si "avanza" y "retrocede" salen al revés, tocar **Invertir**.

## Cómo mide
- Señal: (cadera − apoyo), proyectada en la dirección principal del movimiento visto al calibrar (línea amarilla), / largo del tronco. Sin calibrar usa solo lo horizontal. El apoyo es un punto visible que casi no se mueva al calibrar; si no hay ninguno, un punto fijo de la imagen (la cámara no debe moverse).
- Ciclo: atrás → adelante → regresar al menos 70 %. Un rebote no duplica; medio recorrido cuenta como parcial.
- Duración: desde que sale de atrás hasta que vuelve (aproximada, suele quedar ~10 % corta).
- Umbrales: `js/config.js`.

## Qué NO puede medir una cámara 2D así
- La rotación o inclinación de la pelvis (solo hay un punto de cadera por lado).
- Distancias en cm reales: la opción de cm es una escala aproximada a partir del largo que escribas.
- Movimiento hacia la cámara o alejándose; si giras el cuerpo, el recorrido se ve más corto.
- La cadera de MediaPipe es una estimación: la ropa holgada y la inclinación del tronco la desplazan.

## Estado de las pruebas
Probado: la lógica con datos sintéticos (`npm test`, Node 18+) y la interfaz en Chrome de escritorio
(también con tamaño de teléfono) con cámara falsa y un esqueleto simulado.
**No probado:** MediaPipe real, una persona real, la tablet o el teléfono físicos, ni GitHub Pages.

Límite visto en simulación: fiable hasta ~2 ciclos/s a 30 FPS; más rápido o con pocos FPS pierde ciclos.
