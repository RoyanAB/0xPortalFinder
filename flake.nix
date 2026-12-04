{
  description = "End gateway finder reverse-engineering toolchain";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
      pkgsFor = forAllSystems (system:
        import nixpkgs { inherit system; });
    in {
      packages = forAllSystems (system:
        let
          pkgs = pkgsFor.${system};
        in {
          default = pkgs.stdenvNoCC.mkDerivation {
            pname = "end-gateway-finder";
            version = "1.0.0";
            src = self;
            nativeBuildInputs = [ pkgs.gnumake ];

            dontConfigure = true;

            buildPhase = ''
              make site
            '';

            installPhase = ''
              mkdir -p "$out"
              cp dist/* "$out/"
            '';
          };
        });

      devShells = forAllSystems (system:
        let
          pkgs = pkgsFor.${system};
        in {
          default = pkgs.mkShell {
            packages = with pkgs; [
              emscripten
              wabt
              binaryen
              python3
              gnumake
              gcc
              nodejs
            ];

            shellHook = ''
              export EM_CACHE="''${EM_CACHE:-$PWD/.emscripten-cache}"
            '';
          };
        });
    };
}
