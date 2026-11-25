# Simulador do Firebase para os testes (passo 9.2). Em contêiner porque o do
# Firestore pede Java 21, e assim ninguém precisa instalá-lo.
FROM eclipse-temurin:21-jre AS java

FROM node:22-bookworm-slim
COPY --from=java /opt/java/openjdk /opt/java/openjdk
ENV JAVA_HOME=/opt/java/openjdk PATH="/opt/java/openjdk/bin:${PATH}" CI=1
RUN npm install --global firebase-tools@15.36.0 && firebase setup:emulators:firestore
WORKDIR /aura
# `demo-` no nome do projeto: o simulador recusa qualquer serviço de verdade.
CMD ["firebase", "emulators:start", "--project", "demo-aura", "--only", "auth,firestore"]
