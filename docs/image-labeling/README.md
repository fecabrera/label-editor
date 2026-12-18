# Etiquetado de imágenes

## Abrir y guardar

- **Importar PNG** inicia un nuevo espacio de trabajo con un archivo PNG local.
- **Abrir** permite seleccionar una carpeta de proyecto que contenga el archivo `project.json` y la imagen PNG vinculada.
- **Guardar** escribe el archivo `project.json` y el PNG original en la carpeta de proyecto seleccionada. Si el navegador no puede escribir directamente en una carpeta, descarga un archivo ZIP que contiene la carpeta. Descomprímelo antes de abrir el proyecto.
- Al importar o abrir otra imagen, se reemplaza el espacio de trabajo actual. Guarda tus cambios primero.

## Etiquetar puntos

El modo Seleccionar está activo de forma predeterminada. Haz doble clic en cualquier punto de la imagen para añadir una etiqueta, o presiona L y haz clic en un punto. Escribe el nombre. En **Notas** puedes registrar el nivel de confianza u otras observaciones. Este campo es opcional y admite varias líneas. Pulsa **Añadir etiqueta**. Para consultar o cambiar las notas, pulsa el lápiz de la etiqueta y luego **Guardar**. Cada punto aparece en el lienzo y en el panel lateral izquierdo con sus coordenadas originales en píxeles.

Haz clic en una etiqueta para seleccionarla. Mantén presionada Mayús o Ctrl/Comando al hacer clic para seleccionar varias etiquetas. También puedes arrastrar un rectángulo sobre la imagen para seleccionar un grupo. Haz clic en una fila del panel lateral para seleccionar la etiqueta. Haz doble clic en la fila para centrar el punto en el lienzo. Haz doble clic en un punto existente o usa el botón del lápiz para editarlo. Supr elimina las etiquetas seleccionadas. Las funciones Deshacer y Rehacer permiten revertir o repetir adiciones, ediciones y eliminaciones.

Las etiquetas mantienen su posición respecto de la imagen al desplazar el lienzo o cambiar el zoom.

En el modo Seleccionar, arrastra una etiqueta en el lienzo para cambiar sus coordenadas. Si seleccionaste varias etiquetas, arrastra cualquiera de ellas para moverlas juntas. Las etiquetas se mantienen dentro de la imagen y conservan la distancia entre sí. Puedes deshacer el movimiento completo.

Para cambiar el orden de las etiquetas, arrastra el icono con seis puntos hacia arriba o hacia abajo. La fila sigue al cursor y las demás se desplazan para mostrar dónde quedará. También puedes enfocar ese icono y usar las flechas del teclado. Cada etiqueta tiene un botón de edición (lápiz) y uno de eliminación (papelera). El proyecto conserva el orden al guardarlo. Puedes deshacer y rehacer los cambios de orden.

## Navegar por el lienzo

La barra de herramientas muestra únicamente iconos. Las teclas V, M y L aparecen en las esquinas de los botones Seleccionar, Mover y Etiquetar. Coloca el cursor sobre un botón para ver su nombre.

| Entrada | Acción |
| --- | --- |
| V | Seleccionar |
| M | Mover |
| L | Etiquetar |
| Mantener presionada la barra espaciadora en Seleccionar | Desplazar temporalmente |
| Desplazamiento con el trackpad | Mover en ambos ejes |
| Rueda del ratón | Desplazar horizontalmente |
| Mayús + rueda del ratón | Desplazar verticalmente |
| Ctrl/Comando + rueda | Cambiar el zoom alrededor del cursor |
| Ctrl/Comando + Z | Deshacer |
| Ctrl/Comando + Mayús + Z | Rehacer |
| Ctrl/Comando + A | Seleccionar todo |
| Supr/Retroceso | Eliminar la selección |
| Esc | Deseleccionar |

Los controles de la esquina inferior derecha permiten acercar, alejar y ajustar la imagen al espacio disponible. La cuadrícula de puntos acompaña el desplazamiento del lienzo. La detección de la rueda del ratón y del trackpad depende de la información que proporciona el navegador, por lo que puede variar según el dispositivo. Usa el modo Mover para desplazar el lienzo mediante arrastre.

La vista previa debajo del panel lateral, del mismo ancho, amplía una región de hasta 100 × 100 píxeles originales alrededor de la etiqueta seleccionada. Una cruz en el centro indica la posición exacta de la etiqueta. Si seleccionas varias etiquetas, muestra la última que se añadió a la selección. La vista previa se actualiza al mover la etiqueta.

Encima de la imagen aparecen el nombre y las coordenadas de la etiqueta, por ejemplo, «Núcleo ovalado • 493, 500». Las notas aparecen debajo de la imagen.

## Buscar etiquetas

Escribe parte del nombre o de las notas en el buscador del panel lateral. Por ejemplo, busca «confianza alta». El panel y el lienzo muestran solo las coincidencias. La búsqueda ignora las mayúsculas y las tildes. Pulsa Enter para volver al lienzo con el filtro activo. Borra la búsqueda para ver todas las etiquetas. Al guardar, el proyecto incluye todas las etiquetas.
